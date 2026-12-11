use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

use byteorder::{LittleEndian, ReadBytesExt, WriteBytesExt};
use dicom_core::value::Value as DicomValue;
use dicom_dictionary_std::tags;
use dicom_object::open_file;
use flate2::read::ZlibDecoder;
use flate2::write::ZlibEncoder;
use flate2::Compression;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::error::ImagingError;
use crate::morita::load_jm_volume_normalized;
use crate::types::SeriesInfo;

pub const HU_MIN: f32 = -1000.0;
pub const HU_MAX: f32 = 3000.0;
pub const VTI_ZLIB_BLOCK_SIZE: usize = 32_768;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QualityPreset {
    Fast,
    Standard,
    High,
    Native,
}

impl QualityPreset {
    pub fn requested_spacing(self) -> Option<[f64; 3]> {
        match self {
            Self::Fast => Some([1.0, 1.0, 1.0]),
            Self::Standard => Some([0.5, 0.5, 0.5]),
            Self::High => Some([0.3, 0.3, 0.3]),
            Self::Native => None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fast => "fast",
            Self::Standard => "standard",
            Self::High => "high",
            Self::Native => "native",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeCacheMeta {
    pub dimensions: [usize; 3],
    pub spacing: [f64; 3],
    pub origin: [f64; 3],
    pub hu_min: f32,
    pub hu_max: f32,
    pub raw_file: String,
    pub vti_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConvertedVolume {
    pub series_uid: String,
    pub vti_path: PathBuf,
    pub raw_path: PathBuf,
    pub meta_path: PathBuf,
    pub dimensions: [usize; 3],
    pub spacing: [f64; 3],
    pub origin: [f64; 3],
}

pub fn safe_series_uid(series_uid: &str) -> String {
    series_uid
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .take(50)
        .collect()
}

#[inline]
pub fn hu_to_normalized(hu: f32) -> f32 {
    ((hu - HU_MIN) / (HU_MAX - HU_MIN)).clamp(0.0, 1.0)
}

#[inline]
pub fn normalized_to_hu(norm: f32) -> f32 {
    norm * (HU_MAX - HU_MIN) + HU_MIN
}

pub fn read_dicom_slice_hu(path: &Path) -> Result<(Vec<f32>, usize, usize), ImagingError> {
    let obj = open_file(path).map_err(|e| ImagingError::Dicom(e.to_string()))?;

    let rows = obj
        .element(tags::ROWS)
        .map_err(|e| ImagingError::Dicom(format!("Missing Rows: {e}")))?
        .to_int::<usize>()
        .map_err(|e| ImagingError::Dicom(format!("Invalid Rows: {e}")))?;
    let cols = obj
        .element(tags::COLUMNS)
        .map_err(|e| ImagingError::Dicom(format!("Missing Columns: {e}")))?
        .to_int::<usize>()
        .map_err(|e| ImagingError::Dicom(format!("Invalid Columns: {e}")))?;

    let bits_allocated = obj
        .element(tags::BITS_ALLOCATED)
        .ok()
        .and_then(|e| e.to_int::<u16>().ok())
        .unwrap_or(16);
    let pixel_rep = obj
        .element(tags::PIXEL_REPRESENTATION)
        .ok()
        .and_then(|e| e.to_int::<u16>().ok())
        .unwrap_or(0);
    let rescale_slope = obj
        .element(tags::RESCALE_SLOPE)
        .ok()
        .and_then(|e| e.to_float64().ok())
        .unwrap_or(1.0) as f32;
    let rescale_intercept = obj
        .element(tags::RESCALE_INTERCEPT)
        .ok()
        .and_then(|e| e.to_float64().ok())
        .unwrap_or(0.0) as f32;

    let pixel_el = obj
        .element(tags::PIXEL_DATA)
        .map_err(|e| ImagingError::Dicom(format!("Missing PixelData: {e}")))?;

    let raw_bytes: Vec<u8> = match pixel_el.value() {
        DicomValue::Primitive(prim) => prim.to_bytes().into_owned(),
        _ => {
            return Err(ImagingError::Dicom(
                "Encapsulated/compressed PixelData requires uncompressed transfer syntax"
                    .to_string(),
            ));
        }
    };

    let expected_pixels = rows * cols;
    let mut hu_pixels = Vec::with_capacity(expected_pixels);

    match bits_allocated {
        16 => {
            if raw_bytes.len() < expected_pixels * 2 {
                return Err(ImagingError::Dicom(
                    "PixelData shorter than Rows * Columns * 2".to_string(),
                ));
            }
            for chunk in raw_bytes[..expected_pixels * 2].chunks_exact(2) {
                let raw_val = if pixel_rep == 1 {
                    i16::from_le_bytes([chunk[0], chunk[1]]) as f32
                } else {
                    u16::from_le_bytes([chunk[0], chunk[1]]) as f32
                };
                hu_pixels.push(raw_val * rescale_slope + rescale_intercept);
            }
        }
        8 => {
            if raw_bytes.len() < expected_pixels {
                return Err(ImagingError::Dicom(
                    "PixelData shorter than Rows * Columns".to_string(),
                ));
            }
            for &byte in &raw_bytes[..expected_pixels] {
                let raw_val = if pixel_rep == 1 {
                    (byte as i8) as f32
                } else {
                    byte as f32
                };
                hu_pixels.push(raw_val * rescale_slope + rescale_intercept);
            }
        }
        other => {
            return Err(ImagingError::Dicom(format!(
                "Unsupported BitsAllocated: {other}"
            )));
        }
    }

    Ok((hu_pixels, cols, rows))
}

/// Writes a VTK XML ImageData (`.vti`) file using `vtkZLibDataCompressor` and
/// `header_type="UInt32"` raw appended data, directly compatible with VTK.js
/// `vtkXMLImageDataReader`.
///
/// `voxels_x_fastest` MUST be ordered with X varying fastest: `idx = x + nx * (y + ny * z)`.
pub fn write_vti_zlib(
    path: &Path,
    voxels_x_fastest: &[f32],
    dims: [usize; 3],
    spacing: [f64; 3],
    origin: [f64; 3],
) -> Result<(), ImagingError> {
    let [nx, ny, nz] = dims;
    if nx == 0 || ny == 0 || nz == 0 {
        return Err(ImagingError::InvalidInput(
            "Volume dimensions must be positive".to_string(),
        ));
    }
    if voxels_x_fastest.len() != nx * ny * nz {
        return Err(ImagingError::InvalidInput(format!(
            "Expected {} voxels, got {}",
            nx * ny * nz,
            voxels_x_fastest.len()
        )));
    }

    let mut raw_le = Vec::with_capacity(voxels_x_fastest.len() * 4);
    for &val in voxels_x_fastest {
        raw_le.extend_from_slice(&val.to_le_bytes());
    }

    let chunks: Vec<&[u8]> = raw_le.chunks(VTI_ZLIB_BLOCK_SIZE).collect();
    let num_blocks = chunks.len() as u32;
    let block_size = VTI_ZLIB_BLOCK_SIZE as u32;
    let last_block_size = chunks.last().map(|c| c.len() as u32).unwrap_or(0);

    let compressed_blocks: Result<Vec<Vec<u8>>, ImagingError> = chunks
        .par_iter()
        .map(|chunk| {
            let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
            encoder.write_all(chunk)?;
            Ok(encoder.finish()?)
        })
        .collect();
    let compressed_blocks = compressed_blocks?;

    let xml_header = format!(
        "<?xml version=\"1.0\"?>\n\
         <VTKFile type=\"ImageData\" version=\"0.1\" byte_order=\"LittleEndian\" header_type=\"UInt32\" compressor=\"vtkZLibDataCompressor\">\n\
           <ImageData WholeExtent=\"0 {} 0 {} 0 {}\" Origin=\"{:.6} {:.6} {:.6}\" Spacing=\"{:.6} {:.6} {:.6}\">\n\
             <Piece Extent=\"0 {} 0 {} 0 {}\">\n\
               <PointData Scalars=\"ImageScalars\">\n\
                 <DataArray type=\"Float32\" Name=\"ImageScalars\" NumberOfComponents=\"1\" format=\"appended\" offset=\"0\"/>\n\
               </PointData>\n\
               <CellData/>\n\
             </Piece>\n\
           </ImageData>\n\
           <AppendedData encoding=\"raw\">\n_",
        nx - 1,
        ny - 1,
        nz - 1,
        origin[0],
        origin[1],
        origin[2],
        spacing[0],
        spacing[1],
        spacing[2],
        nx - 1,
        ny - 1,
        nz - 1,
    );

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let tmp_path = path.with_extension("vti.tmp");
    {
        let mut out = File::create(&tmp_path)?;
        out.write_all(xml_header.as_bytes())?;
        out.write_u32::<LittleEndian>(num_blocks)?;
        out.write_u32::<LittleEndian>(block_size)?;
        out.write_u32::<LittleEndian>(last_block_size)?;
        for block in &compressed_blocks {
            out.write_u32::<LittleEndian>(block.len() as u32)?;
        }
        for block in &compressed_blocks {
            out.write_all(block)?;
        }
        out.write_all(b"\n  </AppendedData>\n</VTKFile>\n")?;
        out.flush()?;
    }
    fs::rename(&tmp_path, path)?;
    Ok(())
}

fn parse_xml_attr(xml: &str, attr_name: &str) -> Result<String, ImagingError> {
    let needle = format!("{attr_name}=\"");
    let start = xml
        .find(&needle)
        .ok_or_else(|| ImagingError::InvalidInput(format!("Missing VTI attribute {attr_name}")))?
        + needle.len();
    let end = xml[start..]
        .find('"')
        .ok_or_else(|| ImagingError::InvalidInput(format!("Unterminated VTI attribute {attr_name}")))?;
    Ok(xml[start..start + end].to_string())
}

pub fn read_vti_zlib(
    path: &Path,
) -> Result<(Vec<f32>, [usize; 3], [f64; 3], [f64; 3]), ImagingError> {
    let bytes = fs::read(path)?;
    let marker = b"<AppendedData encoding=\"raw\">";
    let marker_pos = bytes
        .windows(marker.len())
        .position(|w| w == marker)
        .ok_or_else(|| ImagingError::InvalidInput("Missing AppendedData marker".to_string()))?;

    let xml_part = String::from_utf8_lossy(&bytes[..marker_pos]);
    let extent_vals: Vec<usize> = parse_xml_attr(&xml_part, "WholeExtent")?
        .split_whitespace()
        .filter_map(|s| s.parse::<usize>().ok())
        .collect();
    if extent_vals.len() != 6 {
        return Err(ImagingError::InvalidInput("Invalid WholeExtent".to_string()));
    }
    let dims = [
        extent_vals[1] - extent_vals[0] + 1,
        extent_vals[3] - extent_vals[2] + 1,
        extent_vals[5] - extent_vals[4] + 1,
    ];

    let spacing_vals: Vec<f64> = parse_xml_attr(&xml_part, "Spacing")?
        .split_whitespace()
        .filter_map(|s| s.parse::<f64>().ok())
        .collect();
    let origin_vals: Vec<f64> = parse_xml_attr(&xml_part, "Origin")?
        .split_whitespace()
        .filter_map(|s| s.parse::<f64>().ok())
        .collect();
    if spacing_vals.len() != 3 || origin_vals.len() != 3 {
        return Err(ImagingError::InvalidInput(
            "Invalid Spacing or Origin in VTI".to_string(),
        ));
    }

    let underscore_pos = bytes[marker_pos..]
        .iter()
        .position(|&b| b == b'_')
        .ok_or_else(|| ImagingError::InvalidInput("Missing raw underscore delimiter".to_string()))?
        + marker_pos
        + 1;

    let mut cursor = Cursor::new(&bytes[underscore_pos..]);
    let num_blocks = cursor.read_u32::<LittleEndian>()? as usize;
    let _block_size = cursor.read_u32::<LittleEndian>()? as usize;
    let _last_block_size = cursor.read_u32::<LittleEndian>()? as usize;

    let mut comp_sizes = Vec::with_capacity(num_blocks);
    for _ in 0..num_blocks {
        comp_sizes.push(cursor.read_u32::<LittleEndian>()? as usize);
    }

    let mut decompressed = Vec::with_capacity(dims[0] * dims[1] * dims[2] * 4);
    for comp_len in comp_sizes {
        let pos = cursor.position() as usize;
        let slice = &cursor.get_ref()[pos..pos + comp_len];
        let mut decoder = ZlibDecoder::new(slice);
        decoder.read_to_end(&mut decompressed)?;
        cursor.set_position((pos + comp_len) as u64);
    }

    if decompressed.len() != dims[0] * dims[1] * dims[2] * 4 {
        return Err(ImagingError::InvalidInput(
            "Decompressed VTI payload size mismatch".to_string(),
        ));
    }

    let voxels: Vec<f32> = decompressed
        .chunks_exact(4)
        .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
        .collect();

    Ok((
        voxels,
        dims,
        [spacing_vals[0], spacing_vals[1], spacing_vals[2]],
        [origin_vals[0], origin_vals[1], origin_vals[2]],
    ))
}

pub fn write_volume_cache(
    study_dir: &Path,
    safe_uid: &str,
    voxels_x_fastest: &[f32],
    dims: [usize; 3],
    spacing: [f64; 3],
    origin: [f64; 3],
) -> Result<(PathBuf, PathBuf), ImagingError> {
    let raw_name = format!("volume_{safe_uid}.raw");
    let vti_name = format!("volume_{safe_uid}.vti");
    let raw_path = study_dir.join(&raw_name);
    let meta_path = study_dir.join(format!("volume_{safe_uid}.meta.json"));

    let tmp_raw = study_dir.join(format!("volume_{safe_uid}.raw.tmp"));
    {
        let mut out = File::create(&tmp_raw)?;
        let mut buf = Vec::with_capacity(voxels_x_fastest.len() * 4);
        for &val in voxels_x_fastest {
            buf.extend_from_slice(&val.to_le_bytes());
        }
        out.write_all(&buf)?;
        out.flush()?;
    }
    fs::rename(&tmp_raw, &raw_path)?;

    let meta = VolumeCacheMeta {
        dimensions: dims,
        spacing,
        origin,
        hu_min: HU_MIN,
        hu_max: HU_MAX,
        raw_file: raw_name,
        vti_file: vti_name,
    };
    fs::write(&meta_path, serde_json::to_vec_pretty(&meta).unwrap_or_default())?;

    Ok((raw_path, meta_path))
}

pub fn convert_series_to_vti<F>(
    study_dir: &Path,
    series: &SeriesInfo,
    quality: QualityPreset,
    mut on_progress: F,
) -> Result<ConvertedVolume, ImagingError>
where
    F: FnMut(&str, u8),
{
    on_progress("loading", 10);

    let (voxels_x_fastest, dims, spacing, origin) = if let Some(ref morita_header) =
        series.morita_volume
    {
        let (vol_xyz, dims, spacing, origin) =
            load_jm_volume_normalized(morita_header, quality.requested_spacing())?;
        // Convert Morita CArray3D (x,y,z) where z varies fastest into VTK X-fastest order.
        let [nx, ny, nz] = dims;
        let mut x_fastest = vec![0.0f32; nx * ny * nz];
        for x in 0..nx {
            for y in 0..ny {
                for z in 0..nz {
                    let src_idx = (x * ny + y) * nz + z;
                    let dst_idx = x + nx * (y + ny * z);
                    x_fastest[dst_idx] = vol_xyz[src_idx];
                }
            }
        }
        (x_fastest, dims, spacing, origin)
    } else {
        if series.instances.is_empty() {
            return Err(ImagingError::InvalidInput(
                "Series has no DICOM instances to convert".to_string(),
            ));
        }

        let slices: Result<Vec<(Vec<f32>, usize, usize)>, ImagingError> = series
            .instances
            .par_iter()
            .map(|inst| read_dicom_slice_hu(&inst.file_path))
            .collect();
        let slices = slices?;

        let (_, nx, ny) = slices[0];
        let nz = slices.len();
        let mut x_fastest = vec![0.0f32; nx * ny * nz];

        for (z, (slice_hu, cols, rows)) in slices.iter().enumerate() {
            if *cols != nx || *rows != ny {
                return Err(ImagingError::InvalidInput(
                    "Inconsistent DICOM slice dimensions within 3D series".to_string(),
                ));
            }
            let z_offset = z * nx * ny;
            for (xy_idx, &hu) in slice_hu.iter().enumerate() {
                x_fastest[z_offset + xy_idx] = hu_to_normalized(hu);
            }
        }

        (x_fastest, [nx, ny, nz], series.spacing, series.origin)
    };

    on_progress("compressing_vti", 65);
    let safe_uid = safe_series_uid(&series.series_uid);
    let vti_path = study_dir.join(format!("volume_{safe_uid}.vti"));
    write_vti_zlib(&vti_path, &voxels_x_fastest, dims, spacing, origin)?;

    on_progress("writing_mmap_cache", 90);
    let (raw_path, meta_path) =
        write_volume_cache(study_dir, &safe_uid, &voxels_x_fastest, dims, spacing, origin)?;

    on_progress("complete", 100);

    Ok(ConvertedVolume {
        series_uid: series.series_uid.clone(),
        vti_path,
        raw_path,
        meta_path,
        dimensions: dims,
        spacing,
        origin,
    })
}
