'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { MarkdownMessage } from '@/components/MarkdownMessage';
import { getErrorMessage } from '@/utils/errorHandler';
import {
  FileText,
  Globe,
  Clock,
  Wallet,
  Search,
  Download,
  ExternalLink,
  Printer,
  Share2,
  Check,
  MapPin,
  Phone,
  MessageCircle,
  Send,
  ArrowLeft,
  ArrowRight,
  FileCheck2,
  AlertCircle,
} from 'lucide-react';

interface ServiceDocument {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  category: string;
  country_badge: string | null;
  timeline_label: string | null;
  fee_summary: string | null;
  summary: string | null;
  content_markdown: string | null;
  external_action_label: string | null;
  external_action_url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  file_url: string | null;
  sort_order: number;
  updated_at: string;
}

function isPdfAttachment(doc: ServiceDocument): boolean {
  if (!doc.file_url) return false;
  if (doc.mime_type?.toLowerCase().includes('pdf')) return true;
  return (doc.file_name || doc.file_url).toLowerCase().includes('.pdf');
}

function SupportServicesInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isAuthenticated } = useAuthStore();

  const [docs, setDocs] = useState<ServiceDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeDoc, setActiveDoc] = useState<ServiceDocument | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const trackedViewsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let mounted = true;
    async function loadDocs() {
      setLoading(true);
      setErrorMsg('');
      try {
        const { data, error } = await supabase
          .from('service_documents')
          .select(
            'id, slug, title, subtitle, category, country_badge, timeline_label, fee_summary, summary, content_markdown, external_action_label, external_action_url, file_path, file_name, file_size, mime_type, file_url, sort_order, updated_at'
          )
          .eq('is_published', true)
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false })
          .limit(50);

        if (error) throw error;
        if (!mounted) return;

        const list = (data || []) as ServiceDocument[];
        setDocs(list);

        const slugParam = searchParams.get('doc');
        if (slugParam) {
          const matched = list.find((d) => d.slug === slugParam);
          if (matched) {
            setActiveDoc(matched);
            return;
          }
        }
        if (list.length > 0 && typeof window !== 'undefined' && window.innerWidth >= 1024) {
          setActiveDoc(list[0]);
        }
      } catch (err: any) {
        if (!mounted) return;
        setErrorMsg(
          getErrorMessage(err, 'Unable to load support service guides right now. Please try again shortly.')
        );
      } finally {
        if (mounted) setLoading(false);
      }
    }
    loadDocs();
    return () => {
      mounted = false;
    };
  }, []);

  // Sync query param ?doc=<slug> if user navigates back/forward
  useEffect(() => {
    const slugParam = searchParams.get('doc');
    if (slugParam && docs.length > 0) {
      const matched = docs.find((d) => d.slug === slugParam);
      if (matched && matched.id !== activeDoc?.id) {
        setActiveDoc(matched);
      }
    }
  }, [searchParams, docs]);

  // Increment view count once per active doc selection
  useEffect(() => {
    if (!activeDoc || trackedViewsRef.current.has(activeDoc.id)) return;
    trackedViewsRef.current.add(activeDoc.id);
    supabase.rpc('increment_service_document_view', { p_doc_id: activeDoc.id }).then(
      () => {},
      () => {}
    );
  }, [activeDoc]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(docs.map((d) => d.category).filter(Boolean)))],
    [docs]
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      const catOk = selectedCategory === 'All' || d.category === selectedCategory;
      const searchOk =
        !q ||
        d.title.toLowerCase().includes(q) ||
        (d.subtitle || '').toLowerCase().includes(q) ||
        (d.country_badge || '').toLowerCase().includes(q) ||
        (d.summary || '').toLowerCase().includes(q) ||
        (d.content_markdown || '').toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [docs, selectedCategory, search]);

  const selectDoc = (doc: ServiceDocument) => {
    setActiveDoc(doc);
    router.replace(`/support-services?doc=${encodeURIComponent(doc.slug)}`, { scroll: false });
  };

  const handleCopyLink = async (doc: ServiceDocument) => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}/support-services?doc=${encodeURIComponent(doc.slug)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedSlug(doc.slug);
      setTimeout(() => setCopiedSlug((curr) => (curr === doc.slug ? null : curr)), 2000);
    } catch {
      /* ignore clipboard fallback */
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Top Navbar (hidden when printing) */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <Image
              src="/brand/icon-light.svg"
              alt="Eagle Pathway Global"
              width={29}
              height={32}
              className="h-8 w-auto object-contain"
              priority
            />
            <div className="flex flex-col">
              <span className="font-black text-base tracking-tight text-[#0B2A5B] leading-none">
                Eagle Pathway Global
              </span>
              <span className="text-[10px] text-[#C9A84C] font-bold tracking-widest uppercase mt-0.5">
                Visa &amp; Support Center
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/scholarships"
              className="hidden sm:inline-block px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            >
              Scholarships
            </Link>
            <Link
              href="/tutors"
              className="hidden sm:inline-block px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            >
              Find Tutors
            </Link>
            <Link
              href={isAuthenticated ? '/dashboard' : '/login'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B2A5B] text-white text-xs font-semibold hover:bg-[#0B2A5B]/90 shadow-xs"
            >
              <span>{isAuthenticated ? 'Dashboard' : 'Portal Sign In'}</span>
              <ArrowRight size={13} />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section (hidden when printing) */}
      <section className="bg-gradient-to-br from-[#0B2A5B] via-[#133A7A] to-[#0F2F66] text-white py-10 sm:py-12 px-4 sm:px-6 lg:px-8 print:hidden">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#F6DF98]">
              <FileCheck2 size={13} />
              <span>Official Office &amp; Digital Service Guides</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
              Visa, Work &amp; Application Support Documents
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              Review our complete service scopes, timelines, required document checklists, and transparent fee schedules directly from your phone or tablet—no printed brochures required.
            </p>
          </div>

          <div className="bg-white/10 backdrop-blur-sm border border-white/15 rounded-xl p-4 text-xs space-y-1.5 max-w-sm">
            <p className="font-bold text-[#F6DF98] flex items-center gap-1.5">
              <MapPin size={14} />
              Addis Ababa Walk-In Office
            </p>
            <p className="text-slate-100 leading-relaxed">
              መገናኛ፣ City Square Mall፣ 7ኛ ፎቅ፣ ቢሮ ቁጥር 702
            </p>
            <div className="pt-1 flex flex-wrap gap-2">
              <a
                href="https://wa.me/4915215828900"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white font-semibold text-[11px]"
              >
                <MessageCircle size={12} /> WhatsApp
              </a>
              <a
                href="https://t.me/italy_premiumservice"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-[11px]"
              >
                <Send size={12} /> Telegram
              </a>
              <a
                href="tel:+251985705712"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-[11px]"
              >
                <Phone size={12} /> +251 985 705 712
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Search & Category Bar (hidden when printing) */}
        <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 shadow-xs space-y-3 print:hidden">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-lg">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search country, visa type, or keyword (e.g. Romania, Albania, Germany, ቪዛ)..."
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-blue/20"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    selectedCategory === cat
                      ? 'bg-[#0B2A5B] text-white shadow-xs'
                      : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-700 flex items-center gap-2 print:hidden">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="py-20 text-center text-xs text-slate-500">
            Loading official support documents…
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2">
            <FileText size={32} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-800">No service documents match your filter.</p>
            <p className="text-xs text-slate-500">
              Try clearing your search or reach out directly via WhatsApp (+49 152 158 28900).
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Sidebar / Service List (hidden when printing; on mobile hides when viewing active doc) */}
            <div
              className={`lg:col-span-4 space-y-3 print:hidden ${
                activeDoc ? 'hidden lg:block' : 'block'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider px-1">
                Available Services ({filteredDocs.length})
              </div>
              {filteredDocs.map((doc) => {
                const isSelected = activeDoc?.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => selectDoc(doc)}
                    className={`w-full text-left rounded-xl border p-4 transition-all space-y-2 ${
                      isSelected
                        ? 'bg-white border-[#0B2A5B] ring-2 ring-[#0B2A5B]/10 shadow-sm'
                        : 'bg-white border-slate-200/80 hover:border-slate-300 shadow-xs'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-brand-blue border border-blue-200/60">
                        {doc.category}
                      </span>
                      {doc.country_badge && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700">
                          <Globe size={10} />
                          {doc.country_badge}
                        </span>
                      )}
                    </div>

                    <h2 className="font-bold text-sm text-slate-900 leading-snug">{doc.title}</h2>
                    {doc.summary && (
                      <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{doc.summary}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} className="text-slate-400" />
                        {doc.timeline_label || 'Flexible'}
                      </span>
                      {doc.fee_summary && (
                        <span className="font-bold text-[#0B2A5B]">{doc.fee_summary}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Active Document Reader */}
            <div className={`lg:col-span-8 print:col-span-12 ${activeDoc ? 'block' : 'hidden lg:block'}`}>
              {activeDoc ? (
                <article className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden print:border-0 print:shadow-none">
                  {/* Reader Header */}
                  <div className="p-5 sm:p-7 border-b border-slate-100 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDoc(null);
                          router.replace('/support-services', { scroll: false });
                        }}
                        className="lg:hidden inline-flex items-center gap-1 text-xs font-semibold text-brand-blue"
                      >
                        <ArrowLeft size={14} /> All Services
                      </button>

                      <div className="flex flex-wrap items-center gap-2 ml-auto">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(activeDoc)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                        >
                          {copiedSlug === activeDoc.slug ? (
                            <>
                              <Check size={13} className="text-emerald-600" /> Link Copied
                            </>
                          ) : (
                            <>
                              <Share2 size={13} /> Share Link
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={handlePrint}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                        >
                          <Printer size={13} /> Print / PDF
                        </button>
                        {activeDoc.file_url && (
                          <a
                            href={activeDoc.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={activeDoc.file_name || undefined}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                          >
                            <Download size={13} /> Download File
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-blue-50 text-brand-blue border border-blue-200/70">
                          {activeDoc.category}
                        </span>
                        {activeDoc.country_badge && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700">
                            <Globe size={12} /> {activeDoc.country_badge}
                          </span>
                        )}
                        {activeDoc.timeline_label && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/60">
                            <Clock size={12} /> {activeDoc.timeline_label}
                          </span>
                        )}
                        {activeDoc.fee_summary && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/60">
                            <Wallet size={12} /> {activeDoc.fee_summary}
                          </span>
                        )}
                      </div>

                      <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-snug">
                        {activeDoc.title}
                      </h2>
                      {activeDoc.subtitle && (
                        <p className="text-xs sm:text-sm text-slate-500 font-medium">{activeDoc.subtitle}</p>
                      )}
                    </div>

                    {activeDoc.external_action_url && (
                      <div className="pt-1 print:hidden">
                        <a
                          href={activeDoc.external_action_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B2A5B] hover:bg-[#0B2A5B]/90 text-white text-xs font-bold shadow-xs transition-all"
                        >
                          <span>{activeDoc.external_action_label || 'Open Official Form / Link'}</span>
                          <ExternalLink size={14} />
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Readable Web Content */}
                  <div className="p-5 sm:p-7 space-y-6">
                    {activeDoc.content_markdown && (
                      <div className="text-sm text-slate-800 leading-relaxed">
                        <MarkdownMessage content={activeDoc.content_markdown} />
                      </div>
                    )}

                    {/* Inline PDF Viewer when a PDF file is attached */}
                    {activeDoc.file_url && isPdfAttachment(activeDoc) && (
                      <div className="space-y-2.5 pt-2 print:hidden">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                            <FileText size={14} className="text-brand-blue" />
                            Attached Official PDF ({activeDoc.file_name || 'Document.pdf'})
                          </span>
                          <a
                            href={activeDoc.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-brand-blue hover:underline inline-flex items-center gap-1"
                          >
                            Open Full Screen <ExternalLink size={12} />
                          </a>
                        </div>
                        <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100 h-[620px]">
                          <iframe
                            src={`${activeDoc.file_url}#view=FitH`}
                            title={activeDoc.title}
                            className="w-full h-full"
                          />
                        </div>
                      </div>
                    )}

                    {/* Non-PDF Download Banner */}
                    {activeDoc.file_url && !isPdfAttachment(activeDoc) && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
                        <div className="flex items-center gap-2.5">
                          <FileText size={18} className="text-brand-blue shrink-0" />
                          <div>
                            <p className="text-xs font-bold text-slate-800">
                              {activeDoc.file_name || 'Attached Service Document'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Download the original document file for offline reference.
                            </p>
                          </div>
                        </div>
                        <a
                          href={activeDoc.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={activeDoc.file_name || undefined}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          <Download size={14} /> Download
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Unified Contact Footer */}
                  <div className="bg-slate-50 border-t border-slate-200/80 p-5 sm:p-7 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Eagle Pathway Global — Direct Inquiries &amp; Office Support
                    </h3>
                    <div className="grid sm:grid-cols-2 gap-3 text-xs text-slate-600">
                      <div className="space-y-1">
                        <p>
                          <span className="font-semibold text-slate-800">Office:</span> መገናኛ፣ City Square Mall፣ 7ኛ ፎቅ፣ ቢሮ ቁጥር 702፣ አዲስ አበባ
                        </p>
                        <p>
                          <span className="font-semibold text-slate-800">Phone:</span>{' '}
                          <a href="tel:+251985705712" className="text-brand-blue hover:underline">
                            +251 985 705 712
                          </a>
                        </p>
                      </div>
                      <div className="space-y-1">
                        <p>
                          <span className="font-semibold text-slate-800">WhatsApp:</span>{' '}
                          <a
                            href="https://wa.me/4915215828900"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-700 font-semibold hover:underline"
                          >
                            +49 152 158 28900
                          </a>
                        </p>
                        <p>
                          <span className="font-semibold text-slate-800">Telegram:</span>{' '}
                          <a
                            href="https://t.me/italy_premiumservice"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand-blue font-semibold hover:underline"
                          >
                            @italy_premiumservice
                          </a>{' '}
                          · Channel:{' '}
                          <a
                            href="https://t.me/tegegnpathway"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand-blue hover:underline"
                          >
                            @tegegnpathway
                          </a>
                        </p>
                      </div>
                    </div>
                  </div>
                </article>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                  Select a service guide on the left to view full details.
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default function SupportServicesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-xs text-slate-500">
          Loading official support services…
        </div>
      }
    >
      <SupportServicesInner />
    </Suspense>
  );
}
