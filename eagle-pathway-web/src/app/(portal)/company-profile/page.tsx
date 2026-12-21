'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { getErrorMessage } from '@/utils/errorHandler';
import {
  COMPANY_ORGANIZATION_TYPE_LABELS,
  getCompanyActivationMeta,
  getCompanyMissingFields,
  normalizeEthiopianPhone,
  validatePhone,
} from '@eagle-pathway/shared';
import type { Company, CompanyOrganizationType } from '@eagle-pathway/shared';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  FileCheck,
  Loader2,
  Save,
  ShieldCheck,
  Upload,
} from 'lucide-react';

const FOCUS_SUBJECT_OPTIONS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Amharic',
  'SAT Prep',
  'IELTS / TOEFL',
  'ICT & Programming',
  'Economics',
  'All Primary Subjects',
  'All High School Subjects',
];

export default function CompanyProfilePage() {
  const { user, loadProfile } = useAuthStore();
  const role = (user?.role || '').toLowerCase();
  const isCompany = role === 'company';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);
  const [existingCompany, setExistingCompany] = useState<Company | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState('');
  const [organizationType, setOrganizationType] = useState<CompanyOrganizationType>('tutoring_center');
  const [representativeName, setRepresentativeName] = useState('');
  const [representativeTitle, setRepresentativeTitle] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [telegramChannelUrl, setTelegramChannelUrl] = useState('');
  const [cityLocation, setCityLocation] = useState('Addis Ababa');
  const [overview, setOverview] = useState('');
  const [focusSubjects, setFocusSubjects] = useState<string[]>([]);
  const [hasFormalRegistration, setHasFormalRegistration] = useState(false);
  const [tinNumber, setTinNumber] = useState('');
  const [businessLicenseUrl, setBusinessLicenseUrl] = useState<string | null>(null);
  const [tinCertificateUrl, setTinCertificateUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id || !isCompany) {
      setLoading(false);
      return;
    }
    let active = true;

    async function fetchCompany() {
      try {
        const { data, error } = await supabase
          .from('companies')
          .select('*')
          .eq('user_id', user!.id)
          .maybeSingle();

        if (error) throw error;
        if (!active) return;

        if (data) {
          const c = data as Company;
          setExistingCompany(c);
          setCompanyName(c.company_name || '');
          setOrganizationType(c.organization_type || 'tutoring_center');
          setRepresentativeName(c.representative_name || '');
          setRepresentativeTitle(c.representative_title || '');
          setContactPhone(c.contact_phone || '');
          setContactEmail(c.contact_email || '');
          setTelegramUsername(c.telegram_username || '');
          setTelegramChannelUrl(c.telegram_channel_url || '');
          setCityLocation(c.city_location || 'Addis Ababa');
          setOverview(c.overview || '');
          setFocusSubjects(c.focus_subjects || []);
          setHasFormalRegistration(Boolean(c.has_formal_registration));
          setTinNumber(c.tin_number || '');
          setBusinessLicenseUrl(c.business_license_url || null);
          setTinCertificateUrl(c.tin_certificate_url || null);
          setLogoUrl(c.logo_url || null);
        } else {
          setCompanyName(user?.full_name || '');
          setContactPhone(user?.phone || '');
          setContactEmail(user?.email || '');
          setCityLocation(user?.city || 'Addis Ababa');
        }
      } catch (err) {
        if (active) setSaveError(getErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchCompany();
    return () => {
      active = false;
    };
  }, [user, isCompany]);

  if (!isCompany) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-xs space-y-3">
          <Building2 className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Company Account Required</h1>
          <p className="text-xs text-slate-600">
            This workspace is reserved for registered tutoring centers, education agencies, and academies.
          </p>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-[320px] flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-brand-blue" />
      </div>
    );
  }

  const toggleSubject = (subject: string) => {
    setFocusSubjects((prev) =>
      prev.includes(subject) ? prev.filter((s) => s !== subject) : [...prev, subject]
    );
  };

  const handleFileUpload = async (
    file: File | undefined,
    target: 'logo' | 'business_license' | 'tin_certificate'
  ) => {
    if (!file || !user?.id) return;
    setSaveError(null);
    if (file.size > 5 * 1024 * 1024) {
      setSaveError('Please select a file smaller than 5 MB.');
      return;
    }

    setUploadingField(target);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const bucket = target === 'logo' ? 'company-logos' : 'company-documents';
      const path = `${user.id}/${target}-${Date.now()}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from(bucket)
        .upload(path, file, { upsert: true });
      if (upErr) throw upErr;

      if (target === 'logo') {
        const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
        setLogoUrl(pub.publicUrl);
      } else if (target === 'business_license') {
        setBusinessLicenseUrl(path);
      } else {
        setTinCertificateUrl(path);
      }
      setSaveSuccess('Document uploaded. Remember to click Save Organization Profile to persist changes.');
    } catch (err) {
      setSaveError(getErrorMessage(err));
    } finally {
      setUploadingField(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.id) return;
    setSaveError(null);
    setSaveSuccess(null);

    if (!companyName.trim() || !representativeName.trim() || !contactPhone.trim() || !contactEmail.trim() || !cityLocation.trim() || !overview.trim()) {
      setSaveError('Please fill in all mandatory organization details before saving.');
      return;
    }

    if (!validatePhone(contactPhone)) {
      setSaveError('Please enter a valid Ethiopian contact phone number.');
      return;
    }

    setSaving(true);
    try {
      const normalizedPhone = normalizeEthiopianPhone(contactPhone);
      const cleanTg = telegramUsername.trim().replace(/^@/, '') || null;

      const payload = {
        user_id: user.id,
        company_name: companyName.trim(),
        organization_type: organizationType,
        representative_name: representativeName.trim(),
        representative_title: representativeTitle.trim() || null,
        contact_phone: normalizedPhone,
        contact_email: contactEmail.trim().toLowerCase(),
        telegram_username: cleanTg,
        telegram_channel_url: telegramChannelUrl.trim() || null,
        city_location: cityLocation.trim(),
        overview: overview.trim(),
        focus_subjects: focusSubjects,
        logo_url: logoUrl,
        has_formal_registration: hasFormalRegistration,
        tin_number: tinNumber.trim() || null,
        business_license_url: businessLicenseUrl,
        tin_certificate_url: tinCertificateUrl,
      };

      const { data: saved, error } = await supabase
        .from('companies')
        .upsert(payload, { onConflict: 'user_id' })
        .select('*')
        .single();

      if (error) throw error;

      // Sync non-privileged contact info to users table cleanly
      await supabase
        .from('users')
        .update({
          full_name: representativeName.trim(),
          phone: normalizedPhone,
          city: cityLocation.trim(),
          telegram_username: cleanTg,
        })
        .eq('id', user.id);

      await loadProfile(user.id);
      const updatedCompany = saved as Company;
      setExistingCompany(updatedCompany);

      const reTriggeredReview =
        existingCompany?.verification_status === 'approved' &&
        updatedCompany.verification_status === 'pending';

      setSaveSuccess(
        reTriggeredReview
          ? 'Organization profile updated! Because core identity/location/legal details changed, Admin re-verification is now queued (your 999 ETB payment remains paid).'
          : 'Organization profile saved! Next step: pay 999 ETB via Telebirr (0932508910 — Genene) and send your screenshot to @eagle_tutorials_services on Telegram.'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSaveError(getErrorMessage(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const missing = getCompanyMissingFields({
    company_name: companyName,
    organization_type: organizationType,
    representative_name: representativeName,
    contact_phone: contactPhone,
    contact_email: contactEmail,
    city_location: cityLocation,
    overview,
  });
  const activation = getCompanyActivationMeta(existingCompany);

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-4">
        <div>
          <p className="text-[11px] font-semibold text-indigo-700 uppercase tracking-wider">
            Organization Onboarding &amp; Identity
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Company Profile</h1>
          <p className="text-xs text-slate-500 mt-1">
            Independent Telegram-based agencies without formal licenses or TIN are welcome to register and submit for manual Admin verification.
          </p>
        </div>

        <Link
          href="/company-activation"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 self-start sm:self-auto"
        >
          <span>999 ETB Activation</span>
          <ArrowRight size={14} />
        </Link>
      </div>

      {/* Status pill */}
      {existingCompany && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-800">
            <ShieldCheck size={16} className="text-indigo-700" />
            <span>Status: {activation.label}</span>
          </div>
          <span className="text-slate-500">
            Fee: <strong className="text-slate-800 capitalize">{existingCompany.listing_payment_status}</strong> · Verification:{' '}
            <strong className="text-slate-800 capitalize">{existingCompany.verification_status}</strong>
          </span>
        </div>
      )}

      {existingCompany?.verification_status === 'approved' && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-700" />
          <span>
            <strong>Re-review policy:</strong> Editing organization name, type, representative name, phone, email, city/location, or TIN/license fields triggers a fresh Admin review, while your one-time 999 ETB payment remains marked paid.
          </span>
        </div>
      )}

      {saveSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2.5">
          <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2.5">
          <AlertCircle size={16} className="shrink-0 text-rose-600" />
          <span>{saveError}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {/* Core Identity */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Mandatory Organization Information</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Company / Agency Name *
              </label>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g., Horizon Tutoring Academy"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Organization Type *
              </label>
              <select
                value={organizationType}
                onChange={(e) => setOrganizationType(e.target.value as CompanyOrganizationType)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              >
                {Object.entries(COMPANY_ORGANIZATION_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Representative Full Name *
              </label>
              <input
                type="text"
                required
                value={representativeName}
                onChange={(e) => setRepresentativeName(e.target.value)}
                placeholder="Authorized coordinator name"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Representative Title (Optional)
              </label>
              <input
                type="text"
                value={representativeTitle}
                onChange={(e) => setRepresentativeTitle(e.target.value)}
                placeholder="e.g., Founder / Academic Director"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Official Contact Phone *
              </label>
              <input
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="09XXXXXXXX"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Official Contact Email *
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="contact@agency.com"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                City / Location *
              </label>
              <input
                type="text"
                required
                value={cityLocation}
                onChange={(e) => setCityLocation(e.target.value)}
                placeholder="e.g., Bole, Addis Ababa"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Telegram Contact Username (Optional)
              </label>
              <input
                type="text"
                value={telegramUsername}
                onChange={(e) => setTelegramUsername(e.target.value)}
                placeholder="@your_agency_handle"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Telegram Channel or Group Link (Optional)
            </label>
            <input
              type="url"
              value={telegramChannelUrl}
              onChange={(e) => setTelegramChannelUrl(e.target.value)}
              placeholder="https://t.me/your_channel"
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Organization Overview *
            </label>
            <textarea
              required
              rows={4}
              value={overview}
              onChange={(e) => setOverview(e.target.value)}
              placeholder="Describe the students you serve, teaching subjects, grades, and how tutors collaborate with your team."
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              Focus Teaching Subjects (Optional)
            </label>
            <div className="flex flex-wrap gap-2">
              {FOCUS_SUBJECT_OPTIONS.map((subj) => {
                const selected = focusSubjects.includes(subj);
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => toggleSubject(subj)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      selected
                        ? 'bg-brand-blue text-white border-brand-blue'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {subj}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Optional Registration Docs & Branding */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Optional Business Verification &amp; Branding
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Business license and TIN uploads are completely optional. Independent Telegram tutoring agencies can leave them unchecked and still undergo manual Admin verification.
            </p>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={hasFormalRegistration}
              onChange={(e) => setHasFormalRegistration(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>We have a formal Ethiopian business license or TIN certificate to attach</span>
          </label>

          {hasFormalRegistration && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  TIN Number (Optional)
                </label>
                <input
                  type="text"
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                  placeholder="10-digit TIN"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business License (Optional)
                </label>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-700">
                  {uploadingField === 'business_license' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  {businessLicenseUrl ? (
                    <span className="inline-flex items-center gap-1">
                      <span>Uploaded</span>
                      <Check size={13} className="text-emerald-600" />
                      <span>(Replace)</span>
                    </span>
                  ) : (
                    <span>Upload License</span>
                  )}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0], 'business_license')}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  TIN Certificate (Optional)
                </label>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-700">
                  {uploadingField === 'tin_certificate' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  {tinCertificateUrl ? (
                    <span className="inline-flex items-center gap-1">
                      <span>Uploaded</span>
                      <Check size={13} className="text-emerald-600" />
                      <span>(Replace)</span>
                    </span>
                  ) : (
                    <span>Upload TIN Cert</span>
                  )}
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e.target.files?.[0], 'tin_certificate')}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="pt-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Company Logo (Optional)
            </label>
            <div className="flex items-center gap-4">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Company Logo"
                  className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                  <Building2 size={20} />
                </div>
              )}
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs font-semibold text-slate-700">
                {uploadingField === 'logo' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <FileCheck size={14} />
                )}
                <span>{logoUrl ? 'Change Logo' : 'Upload Logo (PNG/JPG)'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileUpload(e.target.files?.[0], 'logo')}
                />
              </label>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-xs text-slate-500">
            {missing.length > 0 ? `${missing.length} mandatory field(s) remaining.` : 'All mandatory fields completed.'}
          </span>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90 disabled:opacity-60 shadow-xs"
          >
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            <span>{saving ? 'Saving...' : 'Save Organization Profile'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
