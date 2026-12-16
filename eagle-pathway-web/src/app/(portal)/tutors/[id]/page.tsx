'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import type { Tutor, TutorReview } from '@eagle-pathway/shared';
import {
  calculateBookingBreakdown,
  EAGLE_OFFICIAL_PAYMENT_CHANNELS,
} from '@eagle-pathway/shared';
import {
  ArrowLeft,
  Star,
  CheckCircle2,
  Calendar,
  Clock,
  MapPin,
  Globe,
  Home,
  ShieldCheck,
  AlertCircle,
  Loader2,
  CreditCard,
  Send,
} from 'lucide-react';
import { formatDate } from '@/lib/date';
import { getErrorMessage } from '@/utils/errorHandler';
import { DetailHeroSkeleton } from '@/components/ui/Skeletons';
import Avatar from '@/components/ui/Avatar';

function getTutorSubjects(tData: any): string[] {
  if (Array.isArray(tData?.subjects) && tData.subjects.length > 0) {
    return tData.subjects;
  }
  if (Array.isArray(tData?.user?.interested_subjects) && tData.user.interested_subjects.length > 0) {
    return tData.user.interested_subjects;
  }
  return ['Mathematics', 'Physics', 'Chemistry', 'English', 'SAT Prep'];
}

export default function TutorProfilePage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuthStore();
  const tutorId = params?.id as string;

  const [tutor, setTutor] = useState<Tutor | null>(null);
  const [reviews, setReviews] = useState<TutorReview[]>([]);
  const [loading, setLoading] = useState(true);

  // Booking Form State
  const [selectedSubject, setSelectedSubject] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'online' | 'in_person'>('online');
  const [sessionDate, setSessionDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  });
  const [sessionTime, setSessionTime] = useState('14:00');
  const [durationHours, setDurationHours] = useState(1);
  const [notes, setNotes] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'telebirr' | 'cbe'>('telebirr');
  const [transactionRef, setTransactionRef] = useState('');

  const [bookingLoading, setBookingLoading] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isExistingClient, setIsExistingClient] = useState(false);

  useEffect(() => {
    async function loadTutor() {
      if (!tutorId) return;
      try {
        const [{ data: tData, error: tErr }, { data: rData }] = await Promise.all([
          supabase.rpc('get_public_tutor_directory', { p_tutor_id: tutorId }),
          supabase
            .from('tutor_reviews')
            .select('id, tutor_id, student_id, rating, comment, created_at, student:users(full_name, avatar_url)')
            .eq('tutor_id', tutorId)
            .order('created_at', { ascending: false }),
        ]);

        if (tErr) throw tErr;
        const firstRow = Array.isArray(tData) && tData.length > 0 ? (tData[0] as any) : null;
        const normalizedTutor = firstRow
          ? {
              ...firstRow,
              user: {
                id: firstRow.user_id,
                full_name: firstRow.full_name,
                avatar_url: firstRow.avatar_url,
                university_name: firstRow.university_name,
                city: firstRow.city,
                interested_subjects: firstRow.interested_subjects,
              },
            }
          : null;
        setTutor(normalizedTutor as any);
        setReviews((rData as any) || []);

        const subjectsList = getTutorSubjects(normalizedTutor);
        if (subjectsList.length > 0) {
          setSelectedSubject((curr) => curr || subjectsList[0]);
        }
      } catch (err) {
        console.warn('Load tutor profile error:', err);
      } finally {
        setLoading(false);
      }
    }

    loadTutor();
  }, [tutorId]);

  useEffect(() => {
    if (!user?.id || !tutorId) {
      setIsExistingClient(false);
      return;
    }
    let mounted = true;
    supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', user.id)
      .eq('tutor_id', tutorId)
      .neq('status', 'cancelled')
      .then(({ count }) => {
        if (mounted) setIsExistingClient((count || 0) > 0);
      });
    return () => {
      mounted = false;
    };
  }, [user?.id, tutorId]);

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!user) {
      router.push('/login');
      return;
    }

    if (!tutor?.hourly_rate || Number(tutor.hourly_rate) <= 0) {
      setErrorMsg('This tutor has not set an hourly rate yet. Please contact support or choose another tutor.');
      return;
    }

    const effectiveSubject = selectedSubject || displaySubjects[0] || 'Mathematics';

    if (!sessionDate || !sessionTime || !effectiveSubject) {
      setErrorMsg('Please select a session subject, date, and preferred time.');
      return;
    }

    setBookingLoading(true);
    try {
      const breakdown = calculateBookingBreakdown(tutor.hourly_rate, durationHours, {
        isExistingClient,
      });

      const bookingPayload: Record<string, any> = {
        student_id: user.id,
        tutor_id: tutorId,
        subject: effectiveSubject,
        session_type: deliveryMode,
        session_date: sessionDate,
        session_time: sessionTime,
        duration_hours: durationHours,
        total_amount: breakdown.totalAmount,
        platform_fee: breakdown.platformFee,
        client_agreement_scope: breakdown.clientScope,
        payment_method: paymentMethod,
        status: 'pending',
      };

      if (transactionRef.trim()) {
        bookingPayload.transaction_ref = transactionRef.trim();
      }
      if (notes.trim()) {
        bookingPayload.notes = notes.trim();
      }

      let { error: insertError } = await supabase.from('bookings').insert(bookingPayload);

      // Graceful column fallback if newer optional columns are not yet present in schema cache
      if (insertError && (insertError.code === 'PGRST204' || (insertError as any)?.details?.includes('column') || insertError.message?.includes('column'))) {
        const fallbackPayload: Record<string, any> = {
          student_id: user.id,
          tutor_id: tutorId,
          subject: effectiveSubject,
          session_type: deliveryMode,
          session_date: sessionDate,
          session_time: sessionTime,
          duration_hours: durationHours,
          total_amount: breakdown.totalAmount,
          platform_fee: breakdown.platformFee,
          status: 'pending',
          notes: [notes.trim(), transactionRef.trim() ? `Ref (${paymentMethod}): ${transactionRef.trim()}` : '']
            .filter(Boolean)
            .join(' | ') || undefined,
        };

        const retryRes = await supabase.from('bookings').insert(fallbackPayload);
        insertError = retryRes.error;
      }

      if (insertError) throw insertError;
      setBookingSuccess(true);
    } catch (err: any) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setBookingLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="py-6">
        <DetailHeroSkeleton />
      </div>
    );
  }

  if (!tutor) {
    return (
      <div className="py-20 text-center space-y-4 bg-white rounded-xl border border-slate-200/80 p-8 shadow-xs">
        <AlertCircle size={36} className="mx-auto text-amber-500" />
        <h2 className="text-lg font-bold text-slate-900">Tutor Not Found</h2>
        <Link
          href="/tutors"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold hover:bg-brand-blue/90 shadow-xs"
        >
          <ArrowLeft size={14} />
          <span>Back to Tutors Marketplace</span>
        </Link>
      </div>
    );
  }

  const hasConfiguredRate = Boolean(tutor.hourly_rate && Number(tutor.hourly_rate) > 0);
  const hourlyRate = hasConfiguredRate ? Number(tutor.hourly_rate) : 0;
  const { subtotal, platformFee, totalAmount } = calculateBookingBreakdown(hourlyRate, durationHours, {
    isExistingClient,
  });
  const displaySubjects = getTutorSubjects(tutor);

  return (
    <div className="space-y-6 max-w-6xl mx-auto animate-in fade-in duration-200">
      {/* Back button */}
      <div>
        <Link
          href="/tutors"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-brand-blue transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Back to All Tutors</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left 2 Columns: Tutor Biography & Reviews */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 md:p-7 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row items-start gap-5">
              <Avatar
                src={tutor.user?.avatar_url}
                name={tutor.user?.full_name}
                size="xl"
                className="shadow-xs"
              />

              <div className="space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                    {tutor.user?.full_name || 'Verified Tutor'}
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 text-brand-blue text-[11px] font-semibold border border-blue-200/60">
                    <ShieldCheck size={13} className="text-brand-blue" />
                    <span>Verified Educator</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-[11px] font-bold border border-emerald-200 shadow-xs">
                    {hasConfiguredRate ? `💰 ${hourlyRate} ETB / hr` : 'Rate Not Configured'}
                  </span>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-600">
                  <div className="flex items-center gap-1 text-amber-500 font-semibold">
                    <Star size={13} className="fill-amber-400 text-amber-400" />
                    <span>{(tutor.rating || 5.0).toFixed(1)}</span>
                    <span className="text-slate-400 font-normal">({reviews.length} reviews)</span>
                  </div>
                  <span>•</span>
                  <span>{tutor.total_sessions ? `${tutor.total_sessions} sessions conducted` : 'New Tutor'}</span>
                </div>

                {(tutor.education || (tutor.user as any)?.university_name) && (
                  <p className="text-xs text-slate-500 font-medium">
                    🎓 {tutor.education || (tutor.user as any)?.university_name}
                  </p>
                )}
                {(tutor.user as any)?.teaching_experience && (
                  <p className="text-xs text-slate-500">
                    Experience: {(tutor.user as any).teaching_experience}
                  </p>
                )}
              </div>
            </div>

            {/* About */}
            <div className="space-y-2.5 pt-5 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Biography &amp; Background</p>
              <h2 className="text-sm font-bold text-slate-900">About the Instructor</h2>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                {tutor.bio || 'Dedicated educator with deep expertise in coaching students for competitive university entry examinations and foundational STEM subjects.'}
              </p>
            </div>

            {/* Specializations */}
            <div className="space-y-2.5 pt-5 border-t border-slate-100">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Academic Expertise</p>
              <h2 className="text-sm font-bold text-slate-900">Teaching Subjects</h2>
              <div className="flex flex-wrap gap-2">
                {displaySubjects.map((s) => (
                  <span
                    key={s}
                    className="px-3 py-1 rounded-xl bg-slate-100 text-slate-800 text-xs font-semibold"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Student Reviews Section */}
          <div className="bg-white rounded-xl border border-slate-200/80 p-6 md:p-7 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Student Feedback</p>
                <h2 className="text-sm font-bold text-slate-900">
                  Reviews &amp; Ratings ({reviews.length})
                </h2>
              </div>
            </div>

            {reviews.length === 0 ? (
              <p className="text-xs text-slate-500 italic py-2">
                No published reviews yet. Be the first student to review this instructor after your session!
              </p>
            ) : (
              <div className="space-y-3">
                {reviews.map((r) => (
                  <div
                    key={r.id}
                    className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-xs text-slate-900">
                        {r.student?.full_name || 'Verified Scholar'}
                      </span>
                      <div className="flex items-center gap-1 text-amber-500">
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            size={11}
                            className={i < (r.rating || 5) ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{r.comment}</p>
                    <p className="text-[10px] text-slate-400 font-medium">
                      {r.created_at ? formatDate(new Date(r.created_at), 'MMM d, yyyy') : 'Recent'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right 1 Column: Interactive Booking Checkout (Hidden for Company Accounts) */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-5 md:p-6 shadow-xs sticky top-24 space-y-5">
          <div className="border-b border-slate-100 pb-3">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Session Pricing</p>
            <div className="mt-0.5">
              <span className="text-2xl font-bold text-slate-900 tracking-tight">{hourlyRate} ETB</span>
              <span className="text-xs text-slate-500 font-medium"> / hour</span>
            </div>
          </div>

          {user?.role === 'company' ? (
            <div className="p-5 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-3">
              <h3 className="text-sm font-bold text-indigo-950">Recruit Through Company Vacancies</h3>
              <p className="text-xs text-indigo-900 leading-relaxed">
                Publish a tutoring vacancy from your company workspace so verified instructors apply with their resume summary, phone, and Telegram contact details.
              </p>
              <Link
                href="/company-vacancies"
                className="inline-flex items-center justify-center w-full py-2.5 px-4 rounded-xl bg-brand-blue text-white text-xs font-bold hover:bg-brand-blue/90"
              >
                Open Vacancies &amp; Applicants
              </Link>
            </div>
          ) : bookingSuccess ? (
            <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200/70 text-center space-y-3">
              <CheckCircle2 size={36} className="text-emerald-600 mx-auto" />
              <h3 className="text-sm font-bold text-emerald-950">Booking Request Submitted!</h3>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Your session request with {tutor.user?.full_name || 'the tutor'} has been created. The instructor will confirm the session time shortly.
              </p>
              <Link
                href="/bookings"
                className="inline-block mt-2 px-4 py-2 rounded-xl bg-brand-blue text-white text-xs font-semibold shadow-xs hover:bg-brand-blue/90"
              >
                View My Sessions
              </Link>
            </div>
          ) : (
            <form onSubmit={handleBookingSubmit} className="space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {errorMsg}
                </div>
              )}

              {/* Subject Selection */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  Subject
                </label>
                <select
                  value={selectedSubject || (displaySubjects[0] ?? '')}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50/50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                >
                  {displaySubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              {/* Delivery Mode Toggle */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  Delivery Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode('online')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${deliveryMode === 'online'
                        ? 'border-brand-blue bg-brand-blue/5 text-brand-blue ring-1 ring-brand-blue/30'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                  >
                    <Globe size={14} />
                    <span>Online (Meet)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryMode('in_person')}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${deliveryMode === 'in_person'
                        ? 'border-brand-blue bg-brand-blue/5 text-brand-blue ring-1 ring-brand-blue/30'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                  >
                    <Home size={14} />
                    <span>In-Person</span>
                  </button>
                </div>
              </div>

              {/* Date & Time */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={sessionDate}
                    onChange={(e) => setSessionDate(e.target.value)}
                    min={new Date().toISOString().split('T')[0]}
                    required
                    className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                    Time
                  </label>
                  <input
                    type="time"
                    value={sessionTime}
                    onChange={(e) => setSessionTime(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                  />
                </div>
              </div>

              {/* Duration */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                  Duration
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[1, 1.5, 2].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setDurationHours(hrs)}
                      className={`py-2 rounded-xl border text-xs font-semibold transition-all ${durationHours === hrs
                          ? 'border-brand-blue bg-brand-blue/5 text-brand-blue ring-1 ring-brand-blue/30'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                    >
                      {hrs} hr{hrs > 1 ? 's' : ''}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Calculation Summary */}
              <div className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Instructor Fee ({durationHours} hr):</span>
                  <span className="font-medium">{subtotal} ETB</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>{isExistingClient ? 'Platform Commission (0% — Prior Agreement Preserved):' : 'Platform Commission (New Client — 0%):'}</span>
                  <span className="font-semibold">{platformFee} ETB</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 border-t border-slate-200 pt-2 text-xs">
                  <span>Total Amount:</span>
                  <span className="text-brand-blue font-bold">{totalAmount} ETB</span>
                </div>
              </div>

              {/* Payment Instructions */}
              <div className="space-y-2 text-xs">
                <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  Payment Method
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('telebirr')}
                    className={`p-2 rounded-xl border font-semibold text-center transition-all ${paymentMethod === 'telebirr'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/30'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                  >
                    Telebirr
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cbe')}
                    className={`p-2 rounded-xl border font-semibold text-center transition-all ${paymentMethod === 'cbe'
                        ? 'border-purple-600 bg-purple-50 text-purple-800 ring-1 ring-purple-600/30'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                  >
                    CBE Bank
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-slate-100/80 text-[11px] text-slate-700 space-y-1">
                  {paymentMethod === 'telebirr' ? (
                    <p>
                      Pay to Telebirr:{' '}
                      <strong className="text-slate-900 font-bold">
                        {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.name} ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.telebirr.accountNumber})
                      </strong>
                    </p>
                  ) : (
                    <p>
                      Pay to CBE Account:{' '}
                      <strong className="text-slate-900 font-bold">
                        {EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.accountNumber} ({EAGLE_OFFICIAL_PAYMENT_CHANNELS.cbe.name})
                      </strong>
                    </p>
                  )}
                  <p className="text-slate-500">
                    Enter your transaction reference below and send your receipt screenshot to{' '}
                    <a
                      href={EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-brand-blue underline"
                    >
                      {EAGLE_OFFICIAL_PAYMENT_CHANNELS.telegram.handle}
                    </a>{' '}
                    after transfer.
                  </p>
                </div>

                <input
                  type="text"
                  value={transactionRef}
                  onChange={(e) => setTransactionRef(e.target.value)}
                  placeholder="Transaction Ref / Screenshot Ref"
                  className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20 focus:border-brand-blue"
                />
              </div>

              <button
                type="submit"
                disabled={bookingLoading || !hasConfiguredRate}
                className="w-full py-2.5 px-4 rounded-xl bg-brand-blue hover:bg-brand-blue/90 text-white text-xs font-semibold shadow-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
              >
                {bookingLoading ? (
                  <Loader2 size={15} className="animate-spin text-brand-gold" />
                ) : (
                  <>
                    <span>Confirm &amp; Book Session</span>
                    <Send size={13} className="text-brand-gold" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
