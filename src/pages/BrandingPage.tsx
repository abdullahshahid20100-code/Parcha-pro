import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Lock, Plus, Trash2, Upload } from 'lucide-react';
import { Layout } from '../components/Layout.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  createExtraSchool,
  deleteExtraSchool,
  saveSchoolBranding,
  updateExtraSchool,
} from '../lib/dataService.ts';
import { parseUserFacingError } from '../lib/firebase.ts';
import { compressLogoFile, isValidLogoSrc } from '../lib/imageUtils.ts';
import { PLANS } from '../lib/plans.ts';

export function BrandingPage() {
  const {
    user,
    plan,
    schools,
    activeSchoolKey,
    setActiveSchoolKey,
    refreshBranding,
  } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const planDef = PLANS[plan];
  const maxSchools = planDef.maxSchools;
  const canAddMoreSchools = schools.length < maxSchools;

  const [editingKey, setEditingKey] = useState<string>('primary');
  const [schoolName, setSchoolName] = useState('');
  const [tagline, setTagline] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  // Load selected school into form
  useEffect(() => {
    if (editingKey === 'new') {
      setSchoolName('');
      setTagline('');
      setAddress('');
      setPhone('');
      setContactEmail('');
      setLogoDataUrl('');
      return;
    }
    const target =
      schools.find((s) => (s.id || 'primary') === editingKey) ||
      schools.find((s) => (s.id || 'primary') === 'primary');
    if (target) {
      setSchoolName(target.schoolName || '');
      setTagline(target.tagline || '');
      setAddress(target.address || '');
      setPhone(target.phone || '');
      setContactEmail(target.contactEmail || '');
      setLogoDataUrl(target.logoDataUrl || '');
    } else {
      setSchoolName('');
      setTagline('');
      setAddress('');
      setPhone('');
      setContactEmail('');
      setLogoDataUrl('');
    }
  }, [editingKey, schools]);

  const handleStartAddNew = () => {
    setError('');
    setSavedNotice('');
    if (!canAddMoreSchools) {
      setError(
        plan === 'free'
          ? 'Free plan allows only 1 school per email. Upgrade to Basic (Rs 300/mo for 3 schools) or Premium (Rs 1,500/mo unlimited).'
          : 'Basic plan allows up to 3 schools per email. Upgrade to Premium (Rs 1,500/mo) for unlimited schools.'
      );
      return;
    }
    setEditingKey('new');
  };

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
      const payload = {
        schoolName,
        tagline,
        address,
        phone,
        contactEmail,
        logoDataUrl,
      };

      if (editingKey === 'new') {
        if (!canAddMoreSchools) {
          throw new Error(
            plan === 'free'
              ? 'Free plan allows only 1 school per email.'
              : 'Basic plan allows up to 3 schools per email.'
          );
        }
        // If user has no primary school yet, save as primary first
        if (!schools.some((s) => (s.id || 'primary') === 'primary')) {
          await saveSchoolBranding(user.uid, payload);
          await refreshBranding();
          setEditingKey('primary');
          setActiveSchoolKey('primary');
        } else {
          const newId = await createExtraSchool(user.uid, payload);
          await refreshBranding();
          setEditingKey(newId);
          setActiveSchoolKey(newId);
        }
        setSavedNotice('New school added and selected for paper headers.');
      } else if (editingKey === 'primary') {
        await saveSchoolBranding(user.uid, payload);
        await refreshBranding();
        setActiveSchoolKey('primary');
        setSavedNotice('School branding saved. It will appear on every printable exam paper header.');
      } else {
        await updateExtraSchool(user.uid, editingKey, payload);
        await refreshBranding();
        setActiveSchoolKey(editingKey);
        setSavedNotice('School profile updated.');
      }
    } catch (err) {
      setError(parseUserFacingError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExtra = async (schoolId: string) => {
    if (!user || schoolId === 'primary') return;
    setDeletingId(schoolId);
    setError('');
    setSavedNotice('');
    try {
      await deleteExtraSchool(user.uid, schoolId);
      if (activeSchoolKey === schoolId) setActiveSchoolKey('primary');
      if (editingKey === schoolId) setEditingKey('primary');
      await refreshBranding();
      setSavedNotice('School removed.');
    } catch (err) {
      setError(parseUserFacingError(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Layout
      title="School Branding"
      subtitle={`Manage school profiles (${schools.length} / ${
        maxSchools === Infinity ? 'Unlimited' : maxSchools
      } on ${planDef.name})`}
      actions={
        <Link
          to="/plans"
          className="inline-flex items-center px-3 py-2 text-xs font-medium text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 whitespace-nowrap"
        >
          {plan === 'free' ? 'Upgrade for more schools' : `${planDef.name}`}
        </Link>
      }
    >
      <div className="max-w-5xl space-y-6">
        {/* Saved Schools Switcher Bar */}
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Your Schools ({schools.length} /{' '}
                {maxSchools === Infinity ? 'Unlimited' : maxSchools})
              </h2>
              <p className="text-xs text-slate-500">
                Free: 1 school · Basic (Rs 300/mo): up to 3 schools · Premium (Rs 1,500/mo): Unlimited
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartAddNew}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                canAddMoreSchools
                  ? 'bg-[#14532D] text-white hover:bg-[#166534]'
                  : 'bg-slate-100 text-slate-600 border border-slate-300 hover:bg-slate-200'
              }`}
            >
              {canAddMoreSchools ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>Add School</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {schools.map((s) => {
              const key = s.id || 'primary';
              const isEditing = editingKey === key;
              const isActive = activeSchoolKey === key;
              return (
                <div
                  key={key}
                  className={`inline-flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-md border text-xs transition-colors ${
                    isEditing
                      ? 'border-[#14532D] bg-emerald-50/70 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKey(key);
                      setActiveSchoolKey(key);
                      setError('');
                      setSavedNotice('');
                    }}
                    className="inline-flex items-center gap-1.5 font-medium"
                  >
                    {isActive && <Check className="w-3.5 h-3.5 text-[#14532D]" />}
                    <span>{s.schoolName || 'Primary School'}</span>
                    {key === 'primary' && (
                      <span className="text-[10px] text-slate-400">(Main)</span>
                    )}
                  </button>
                  {key !== 'primary' && (
                    <button
                      type="button"
                      disabled={deletingId === key}
                      onClick={() => void handleDeleteExtra(key)}
                      className="p-1 text-slate-400 hover:text-red-700 rounded"
                      aria-label={`Remove ${s.schoolName}`}
                    >
                      {deletingId === key ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Trash2 className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
            {schools.length === 0 && (
              <span className="text-xs text-slate-400 italic">
                Fill the form below to save your first school.
              </span>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-6 space-y-5"
          >
            {error && (
              <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md flex flex-wrap items-center justify-between gap-2">
                <span>{error}</span>
                {!canAddMoreSchools && (
                  <Link to="/plans" className="font-semibold underline text-[#14532D]">
                    View Plans
                  </Link>
                )}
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

            <div className="pt-2 flex justify-end gap-2">
              {editingKey === 'new' && (
                <button
                  type="button"
                  onClick={() => setEditingKey('primary')}
                  className="px-4 py-2.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving || uploadingLogo}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {saving
                    ? 'Saving...'
                    : editingKey === 'new'
                    ? 'Add School'
                    : 'Save Branding'}
                </span>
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
                    <img
                      src="/default_school_logo.png"
                      alt="The Abdullah School System"
                      className="w-12 h-12 object-contain"
                    />
                  )}
                </div>
                <div className="flex-1 text-center min-w-0">
                  <p className="text-sm font-bold uppercase tracking-tight truncate">
                    {schoolName || 'The Abdullah School System'}
                  </p>
                  {tagline && (
                    <p className="text-[11px] italic text-neutral-700 truncate">{tagline}</p>
                  )}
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
      </div>
    </Layout>
  );
}
