import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Trash2, Upload } from 'lucide-react';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { saveSchoolBranding } from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import { compressLogoFile, isValidLogoSrc } from '../lib/imageUtils.ts';

export function BrandingPage() {
  const { user, branding, refreshBranding } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const [schoolName, setSchoolName] = useState('');
  const [tagline, setTagline] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    if (branding) {
      setSchoolName(branding.schoolName || '');
      setTagline(branding.tagline || '');
      setAddress(branding.address || '');
      setPhone(branding.phone || '');
      setContactEmail(branding.contactEmail || '');
      setLogoDataUrl(branding.logoDataUrl || '');
    }
  }, [branding]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSavedNotice('');
    setUploadingLogo(true);
    try {
      const compressed = await compressLogoFile(file);
      setLogoDataUrl(compressed);
    } catch (err) {
      setError(parseUserFacingError(err, 'Could not process logo file.'));
    } finally {
      setUploadingLogo(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!schoolName.trim()) {
      setError('School or Academy Name is required.');
      return;
    }
    setError('');
    setSavedNotice('');
    setSaving(true);
    try {
      await saveSchoolBranding(user.uid, {
        schoolName,
        tagline,
        address,
        phone,
        contactEmail,
        logoDataUrl,
      });
      await refreshBranding();
      setSavedNotice('School branding saved. It will now appear on every printable exam paper header.');
    } catch (err) {
      setError(parseUserFacingError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout
      title="School Branding"
      subtitle="Saved details and logo appear automatically on printable A4 paper headers"
    >
      <div className="max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
        >
          {error && (
            <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}
          {savedNotice && (
            <div className="px-3.5 py-2.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md">
              {savedNotice}
            </div>
          )}

          {/* Logo Upload */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              School / Academy Logo (PNG, JPG, or WebP)
            </label>
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 border border-slate-200 rounded-md bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                {isValidLogoSrc(logoDataUrl) ? (
                  <img
                    src={logoDataUrl}
                    alt="School logo preview"
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <span className="text-[11px] text-slate-400">No logo</span>
                )}
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileChange}
                    className="hidden"
                    id="logo-upload"
                  />
                  <label
                    htmlFor="logo-upload"
                    className="cursor-pointer inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    {uploadingLogo ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>{uploadingLogo ? 'Processing...' : 'Upload Logo'}</span>
                  </label>
                  {logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl('')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Automatically resized to a print-sharp emblem stored directly with your school profile.
                </p>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="school-name">
              School / Academy Name *
            </label>
            <input
              id="school-name"
              type="text"
              required
              maxLength={160}
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="e.g., Pakistan Grammar High School"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="school-tagline">
              Tagline / Affiliation (optional)
            </label>
            <input
              id="school-tagline"
              type="text"
              maxLength={200}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="e.g., Affiliated with BISE Lahore"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="school-address">
              Campus Address
            </label>
            <input
              id="school-address"
              type="text"
              maxLength={300}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g., Block B, Gulshan-e-Iqbal, Karachi"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="school-phone">
                Phone Number
              </label>
              <input
                id="school-phone"
                type="text"
                maxLength={60}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0300-1234567"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="school-email">
                Official Email (optional)
              </label>
              <input
                id="school-email"
                type="email"
                maxLength={160}
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="info@academy.edu.pk"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#14532D]/20 focus:border-[#14532D]"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving || uploadingLogo}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{saving ? 'Saving...' : 'Save Branding'}</span>
            </button>
          </div>
        </form>

        {/* Live Header Preview */}
        <div className="lg:col-span-5 space-y-2">
          <p className="text-xs font-medium text-slate-600">Live A4 Header Preview</p>
          <div className="bg-white border border-slate-200 rounded-lg p-5 font-paper-en text-black">
            <div className="border-b-2 border-black pb-3 flex items-center gap-3">
              <div className="w-14 h-14 shrink-0 flex items-center justify-center">
                {isValidLogoSrc(logoDataUrl) ? (
                  <img src={logoDataUrl} alt="Logo" className="w-12 h-12 object-contain" />
                ) : (
                  <div className="w-12 h-12 border border-slate-300 flex items-center justify-center text-[9px] text-slate-400 uppercase">
                    Logo
                  </div>
                )}
              </div>
              <div className="flex-1 text-center min-w-0">
                <p className="text-sm font-bold uppercase tracking-tight truncate">
                  {schoolName || 'Your School Name'}
                </p>
                {tagline && <p className="text-[11px] italic text-neutral-700 truncate">{tagline}</p>}
                <p className="text-[10px] text-neutral-700 mt-0.5 truncate">
                  {address || 'Campus Address'}
                  {phone ? ` · Tel: ${phone}` : ''}
                </p>
              </div>
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-neutral-700">
              <span>Class: 10th</span>
              <span>Time: 2 Hours</span>
              <span className="tabular-nums">Total Marks: 50</span>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
