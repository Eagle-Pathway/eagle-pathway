import Link from 'next/link';
import type { Metadata } from 'next';
import { createClient } from '@supabase/supabase-js';
import {
  MapPin,
  Clock,
  GraduationCap,
  BookOpen,
  CalendarDays,
  Users,
  ShieldCheck,
  Briefcase,
  Building2,
} from 'lucide-react';
import {
  COMPANY_ORGANIZATION_TYPE_LABELS,
  formatJobStartTime,
  getTutorJobShareUrl,
} from '@eagle-pathway/shared';
import { PublicJobActions } from './PublicJobActions';

export const dynamic = 'force-dynamic';

interface PublicTutorJob {
  id: string;
  place: string | null;
  grade: string | null;
  mode: string | null;
  subjects: string[] | null;
  session_hours: number | null;
  days_per_week: number | null;
  start_time: string | null;
  hourly_rate: number | null;
  gender_preference: string | null;
  notes: string | null;
  status: string;
  created_at: string;
  hired_status_label: string | null;
  poster_type?: string | null;
  vacancy_title?: string | null;
  employment_type?: string | null;
  positions_count?: number | null;
  hired_count?: number | null;
  company_name?: string | null;
  organization_type?: string | null;
  company_logo_url?: string | null;
  company_verified?: boolean | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchPublicTutorJob(id: string): Promise<PublicTutorJob | null> {
  if (!UUID_REGEX.test(id)) return null;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) return null;

  try {
    const client = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.rpc('get_public_tutor_job', { p_job_id: id });
    if (error || !Array.isArray(data) || data.length === 0) {
      return null;
    }
    return data[0] as PublicTutorJob;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const job = await fetchPublicTutorJob(id);

  if (!job) {
    return {
      title: 'Tutoring Opportunity | Eagle Tutorials Services',
      description: 'View verified 1-on-1 tutoring opportunities on Eagle Pathway.',
    };
  }

  const subjectsText =
    Array.isArray(job.subjects) && job.subjects.length > 0
      ? job.subjects.join(', ')
      : 'All Subjects';
  const rateText = job.hourly_rate ? `${job.hourly_rate} ETB/hr` : 'Competitive Rate';
  const statusPrefix = job.status === 'open' ? 'Open Tutor Job' : 'Position Filled';
  const isCompany = job.poster_type === 'company';
  const headline = isCompany && job.vacancy_title ? job.vacancy_title : subjectsText;
  const title = isCompany && job.company_name
    ? `${statusPrefix}: ${headline} at ${job.company_name} · ${rateText}`
    : `${statusPrefix}: ${headline} (${job.place || 'Addis Ababa'}) · ${rateText}`;
  const description = `Grade ${job.grade || 'All Grades'} · ${job.days_per_week || 3} days/week · ${job.session_hours || 2} hrs/session · ${formatJobStartTime(job.start_time)}. Apply through Eagle Tutorials Services.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: getTutorJobShareUrl(job.id),
      siteName: 'Eagle Pathway · Eagle Tutorials Services',
      type: 'website',
    },
  };
}

export default async function PublicTutorJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const job = await fetchPublicTutorJob(id);

  if (!job) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4">
          <div className="max-w-3xl mx-auto flex items-center justify-between">
            <Link href="/" className="text-lg font-extrabold text-[#0B2A5B] tracking-tight">
              Eagle Pathway
            </Link>
            <Link
              href="/login"
              className="text-xs font-bold text-[#0B2A5B] hover:underline"
            >
              Tutor Sign In
            </Link>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm space-y-4">
            <Briefcase size={38} className="mx-auto text-slate-300" />
            <h1 className="text-xl font-bold text-slate-900">Tutoring Request Unavailable</h1>
            <p className="text-sm text-slate-500">
              This tutoring opportunity may have been removed, filled, or is awaiting admin approval.
            </p>
            <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                href="/login?redirect=%2Ftutor-jobs"
                className="px-5 py-2.5 rounded-xl bg-[#0B2A5B] text-white text-xs font-bold hover:bg-[#1E4D9B] transition-colors"
              >
                Sign In to Tutor Jobs
              </Link>
              <Link
                href="/"
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
              >
                Go Home
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const isOpen = job.status === 'open';
  const subjectsList =
    Array.isArray(job.subjects) && job.subjects.length > 0 ? job.subjects : ['All Subjects'];
  const startTimeLabel = formatJobStartTime(job.start_time);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2">
            <span className="text-lg font-extrabold text-[#0B2A5B] tracking-tight">
              Eagle Pathway
            </span>
            <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-[#0B2A5B] border border-blue-200">
              Eagle Tutorials Services
            </span>
          </Link>
          <Link
            href={`/login?redirect=${encodeURIComponent(`/tutor-jobs?jobId=${job.id}`)}`}
            className="text-xs font-bold text-[#0B2A5B] hover:underline"
          >
            Tutor Portal Sign In
          </Link>
        </div>
      </header>

      <main className="flex-1 py-8 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Top Status & Headline */}
            <div className="bg-gradient-to-r from-[#0B2A5B] to-[#1E4D9B] p-6 sm:p-8 text-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    isOpen
                      ? 'bg-emerald-400/20 text-emerald-100 border border-emerald-300/40'
                      : 'bg-white/15 text-slate-100 border border-white/25'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isOpen ? 'bg-emerald-300' : 'bg-slate-300'
                    }`}
                  />
                  {isOpen ? 'Open for Verified Tutors' : job.hired_status_label || 'Position Closed'}
                </span>

                <span className="text-xs font-medium text-blue-100">
                  {job.mode || 'In-Person'} Tutoring
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {job.poster_type === 'company' && job.vacancy_title ? job.vacancy_title : subjectsList.join(', ')}
              </h1>

              {job.poster_type === 'company' && job.company_name && (
                <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white/15 border border-white/25 text-xs font-bold text-white">
                  <Building2 size={14} />
                  <span>{job.company_name}</span>
                  {job.company_verified && <span className="text-emerald-200">· Verified Partner</span>}
                  {job.positions_count && job.positions_count > 1 && (
                    <span className="text-blue-100">
                      · {job.hired_count || 0}/{job.positions_count} Hired
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 text-sm text-blue-100">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin size={15} />
                  {job.place || 'Addis Ababa'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap size={15} />
                  Grade {job.grade || 'All Grades'}
                </span>
              </div>
            </div>

            {/* Key Terms Grid */}
            <div className="p-6 sm:p-8 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200/70">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Hourly Rate
                  </p>
                  <p className="text-lg font-extrabold text-emerald-900 mt-0.5">
                    {job.hourly_rate ? `${job.hourly_rate} ETB` : 'Negotiable'}
                  </p>
                  <p className="text-[10px] text-emerald-700 mt-0.5">0% Commission</p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <CalendarDays size={12} /> Days/Week
                  </p>
                  <p className="text-base font-bold text-slate-900 mt-0.5">
                    {job.days_per_week || 3} days
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Clock size={12} /> Session
                  </p>
                  <p className="text-base font-bold text-slate-900 mt-0.5">
                    {job.session_hours || 2} hrs/day
                  </p>
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Clock size={12} /> Start Time
                  </p>
                  <p className="text-base font-bold text-slate-900 mt-0.5">{startTimeLabel}</p>
                </div>
              </div>

              <div className="space-y-2.5 text-sm text-slate-700">
                <div className="flex items-center gap-2 text-xs text-slate-500 font-semibold uppercase tracking-wider">
                  <BookOpen size={14} className="text-[#0B2A5B]" />
                  <span>Subjects &amp; Preferences</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {subjectsList.map((subj) => (
                    <span
                      key={subj}
                      className="px-3 py-1 rounded-xl bg-blue-50 text-[#0B2A5B] border border-blue-200/70 text-xs font-semibold"
                    >
                      {subj}
                    </span>
                  ))}
                  {job.gender_preference && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-slate-100 text-slate-700 border border-slate-200 text-xs font-medium">
                      <Users size={12} />
                      Preference: {job.gender_preference}
                    </span>
                  )}
                </div>

                {job.notes && (
                  <div className="mt-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs text-slate-700 leading-relaxed">
                    <p className="font-bold text-slate-800 mb-1">Additional Notes</p>
                    <p>{job.notes}</p>
                  </div>
                )}
              </div>

              {/* Trust Strip */}
              <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200/70 flex items-start gap-3 text-xs text-slate-700">
                <ShieldCheck size={18} className="text-[#0B2A5B] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-slate-900">
                    Managed through Eagle Tutorials Services
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    Verified tutors keep 100% of their agreed hourly rate (zero commission deducted). Family contact details are shared privately once shortlisted or hired.
                  </p>
                </div>
              </div>

              {/* Actions */}
              <div className="pt-2 border-t border-slate-100">
                <PublicJobActions
                  jobId={job.id}
                  status={job.status}
                  hiredStatusLabel={job.hired_status_label}
                />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
