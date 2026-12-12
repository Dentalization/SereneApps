import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { ToastProvider } from './contexts/ToastContext';
import XCore from './pages/dentist-portal/x-core';
import ClinicXCore from './pages/clinic-portal/x-core';
import SharedStudyView from './pages/dentist-portal/x-core/SharedStudyView';

export default function App() {
  return (
    <LanguageProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<XCore />} />
              <Route path="/clinic" element={<ClinicXCore />} />
              <Route path="/share/:token" element={<SharedStudyView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}
