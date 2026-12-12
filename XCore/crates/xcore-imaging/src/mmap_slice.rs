use std::fs::{self, File};
use std::io::Cursor;
use std::path::Path;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::{ColorType, ImageEncoder};
use memmap2::Mmap;
use serde::{Deserialize, Serialize};
use xcore_domain::models::SliceAxis;

use crate::error::ImagingError;
use crate::vti::{normalized_to_hu, VolumeCacheMeta};

#[derive(Debug, Clone, Copy)]
pub struct WindowLevel {
    pub center: f32,
    pub width: f32,
}

impl Default for WindowLevel {
    fn default() -> Self {
        Self {
            center: 0.5,
            width: 1.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DensityCategory {
    pub code: String,
    pub label: String,
    pub voxel_count: u64,
    pub percentage: f64,
    pub volume_ml: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoneDensityHistogram {
    pub version: u32,
    pub d1_pct: f64,
    pub d2_pct: f64,
    pub d3_pct: f64,
    pub d4_pct: f64,
    pub density_voxel_count: u64,
    pub categories: Vec<DensityCategory>,
}

pub struct MmapVolume {
    mmap: Mmap,
    pub meta: VolumeCacheMeta,
}

impl MmapVolume {
    pub fn open(meta_path: &Path) -> Result<Self, ImagingError> {
        let meta_bytes = fs::read(meta_path)?;
        let meta: VolumeCacheMeta = serde_json::from_slice(&meta_bytes)
            .map_err(|e| ImagingError::InvalidInput(format!("Invalid volume meta JSON: {e}")))?;

        let raw_path = meta_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join(&meta.raw_file);
        let file = File::open(&raw_path)?;
        let expected_bytes = meta.dimensions[0] * meta.dimensions[1] * meta.dimensions[2] * 4;

        // SAFETY: The raw volume cache file is written atomically via temp-file rename
        // and treated as immutable read-only memory while mapped.
        let mmap = unsafe { Mmap::map(&file)? };
        if mmap.len() < expected_bytes {
            return Err(ImagingError::InvalidInput(format!(
                "Volume cache truncated: expected {expected_bytes} bytes, got {}",
                mmap.len()
            )));
        }

        Ok(Self { mmap, meta })
    }

    #[inline]
    fn voxel(&self, x: usize, y: usize, z: usize) -> f32 {
        let [nx, ny, _] = self.meta.dimensions;
        let idx = x + nx * (y + ny * z);
        let off = idx * 4;
        f32::from_le_bytes([
            self.mmap[off],
            self.mmap[off + 1],
            self.mmap[off + 2],
            self.mmap[off + 3],
        ])
    }

    pub fn axis_len(&self, axis: SliceAxis) -> usize {
        let [nx, ny, nz] = self.meta.dimensions;
        match axis {
            SliceAxis::Axial => nz,
            SliceAxis::Coronal => ny,
            SliceAxis::Sagittal => nx,
        }
    }

    pub fn extract_slice_gray8(
        &self,
        axis: SliceAxis,
        index: usize,
        wl: WindowLevel,
    ) -> Result<(Vec<u8>, u32, u32), ImagingError> {
        let [nx, ny, nz] = self.meta.dimensions;
        let max_len = self.axis_len(axis);
        if index >= max_len {
            return Err(ImagingError::InvalidInput(format!(
                "Slice index {index} out of bounds for {:?} (max {})",
                axis,
                max_len.saturating_sub(1)
            )));
        }

        let width_f = wl.width.max(1e-4);
        let low = wl.center - width_f * 0.5;
        let map_u8 = |val: f32| -> u8 { (((val - low) / width_f).clamp(0.0, 1.0) * 255.0).round() as u8 };

        match axis {
            SliceAxis::Axial => {
                let mut pixels = Vec::with_capacity(nx * ny);
                for y in 0..ny {
                    for x in 0..nx {
                        pixels.push(map_u8(self.voxel(x, y, index)));
                    }
                }
                Ok((pixels, nx as u32, ny as u32))
            }
            SliceAxis::Coronal => {
                let mut pixels = Vec::with_capacity(nx * nz);
                for z_inv in 0..nz {
                    let z = nz - 1 - z_inv;
                    for x in 0..nx {
                        pixels.push(map_u8(self.voxel(x, index, z)));
                    }
                }
                Ok((pixels, nx as u32, nz as u32))
            }
            SliceAxis::Sagittal => {
                let mut pixels = Vec::with_capacity(ny * nz);
                for z_inv in 0..nz {
                    let z = nz - 1 - z_inv;
                    for y in 0..ny {
                        pixels.push(map_u8(self.voxel(index, y, z)));
                    }
                }
                Ok((pixels, ny as u32, nz as u32))
            }
        }
    }

    pub fn render_slice_jpeg(
        &self,
        axis: SliceAxis,
        index: usize,
        wl: WindowLevel,
    ) -> Result<Vec<u8>, ImagingError> {
        let (pixels, w, h) = self.extract_slice_gray8(axis, index, wl)?;
        let mut out = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut out, 90);
        encoder
            .encode(&pixels, w, h, ColorType::L8.into())
            .map_err(|e| ImagingError::InvalidInput(format!("JPEG encode failed: {e}")))?;
        Ok(out)
    }

    pub fn render_middle_axial_preview_png(&self) -> Result<Vec<u8>, ImagingError> {
        let mid_z = self.meta.dimensions[2] / 2;
        let (pixels, w, h) =
            self.extract_slice_gray8(SliceAxis::Axial, mid_z, WindowLevel::default())?;
        let mut out = Cursor::new(Vec::new());
        let encoder = PngEncoder::new(&mut out);
        encoder
            .write_image(&pixels, w, h, ColorType::L8.into())
            .map_err(|e| ImagingError::InvalidInput(format!("PNG encode failed: {e}")))?;
        Ok(out.into_inner())
    }

    pub fn compute_bone_density_histogram(&self) -> BoneDensityHistogram {
        let total = self.meta.dimensions[0] * self.meta.dimensions[1] * self.meta.dimensions[2];
        let mut d1: u64 = 0;
        let mut d2: u64 = 0;
        let mut d3: u64 = 0;
        let mut d4: u64 = 0;

        for idx in 0..total {
            let off = idx * 4;
            let norm = f32::from_le_bytes([
                self.mmap[off],
                self.mmap[off + 1],
                self.mmap[off + 2],
                self.mmap[off + 3],
            ]);
            let hu = normalized_to_hu(norm);
            if hu > 1250.0 {
                d1 += 1;
            } else if hu >= 850.0 {
                d2 += 1;
            } else if hu >= 350.0 {
                d3 += 1;
            } else if hu >= 150.0 {
                d4 += 1;
            }
        }

        let bone_total = d1 + d2 + d3 + d4;
        let pct = |count: u64| -> f64 {
            if bone_total == 0 {
                0.0
            } else {
                ((count as f64 / bone_total as f64) * 10000.0).round() / 100.0
            }
        };
        let voxel_vol_ml =
            (self.meta.spacing[0] * self.meta.spacing[1] * self.meta.spacing[2]) / 1000.0;
        let vol_ml = |count: u64| -> f64 { ((count as f64 * voxel_vol_ml) * 1000.0).round() / 1000.0 };

        let d1_pct = pct(d1);
        let d2_pct = pct(d2);
        let d3_pct = pct(d3);
        let d4_pct = pct(d4);

        BoneDensityHistogram {
            version: 1,
            d1_pct,
            d2_pct,
            d3_pct,
            d4_pct,
            density_voxel_count: bone_total,
            categories: vec![
                DensityCategory {
                    code: "D1".to_string(),
                    label: "Dense cortical (>1250 HU)".to_string(),
                    voxel_count: d1,
                    percentage: d1_pct,
                    volume_ml: vol_ml(d1),
                },
                DensityCategory {
                    code: "D2".to_string(),
                    label: "Good bone (850-1250 HU)".to_string(),
                    voxel_count: d2,
                    percentage: d2_pct,
                    volume_ml: vol_ml(d2),
                },
                DensityCategory {
                    code: "D3".to_string(),
                    label: "Adequate bone (350-850 HU)".to_string(),
                    voxel_count: d3,
                    percentage: d3_pct,
                    volume_ml: vol_ml(d3),
                },
                DensityCategory {
                    code: "D4".to_string(),
                    label: "Poor density (150-350 HU)".to_string(),
                    voxel_count: d4,
                    percentage: d4_pct,
                    volume_ml: vol_ml(d4),
                },
            ],
        }
    }
}

pub fn render_2d_instance_png(path: &Path) -> Result<Vec<u8>, ImagingError> {
    if let Ok(raw) = std::fs::read(path) {
        if let Ok(fmt) = image::guess_format(&raw) {
            if matches!(fmt, image::ImageFormat::Png) {
                return Ok(raw);
            }
            if let Ok(img) = image::load_from_memory_with_format(&raw, fmt) {
                let mut cursor = Cursor::new(Vec::new());
                img.write_to(&mut cursor, image::ImageFormat::Png)
                    .map_err(|e| ImagingError::InvalidInput(format!("PNG encode failed: {e}")))?;
                return Ok(cursor.into_inner());
            }
        }
    }

    let (pixels, rows, cols) = crate::vti::read_dicom_slice_hu(path)?;
    if pixels.is_empty() || rows == 0 || cols == 0 {
        return Err(ImagingError::InvalidInput(
            "2D DICOM instance contains no pixel data".to_string(),
        ));
    }

    let mut min_v = f32::INFINITY;
    let mut max_v = f32::NEG_INFINITY;
    for &v in &pixels {
        if v.is_finite() {
            if v < min_v {
                min_v = v;
            }
            if v > max_v {
                max_v = v;
            }
        }
    }
    let span = (max_v - min_v).max(1.0);
    let mut luma = Vec::with_capacity(pixels.len());
    for &v in &pixels {
        let norm = (((v - min_v) / span) * 255.0).clamp(0.0, 255.0) as u8;
        luma.push(norm);
    }

    let mut out = Vec::new();
    PngEncoder::new(&mut out)
        .write_image(&luma, cols as u32, rows as u32, ColorType::L8.into())
        .map_err(|e| ImagingError::InvalidInput(format!("PNG encode failed: {e}")))?;
    Ok(out)
}
