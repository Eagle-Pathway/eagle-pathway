'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';
import { PublicHeader } from '@/components/layout/PublicHeader';
import {
  GraduationCap,
  Users,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Star,
  Award,
  BookOpen,
  Wallet,
  ShieldCheck,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Wand2,
  Smartphone,
  Download,
  Search,
  HelpCircle,
  ChevronDown,
  Globe,
  Clock,
  Check,
} from 'lucide-react';

export default function LandingPage() {
  const router = useRouter();
  const { isAuthenticated } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'students' | 'tutors' | 'parents'>('students');

  // If redirected from OAuth with ?code= or ?error= to root landing page, forward directly to /auth/callback
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('code') || params.get('error') || params.get('error_description')) {
        router.replace(`/auth/callback${window.location.search}`);
      }
    }
  }, [router]);

  // Hero Search State
  const [heroSearchType, setHeroSearchType] = useState<'scholarships' | 'tutors'>('scholarships');
  const [heroSearchQuery, setHeroSearchQuery] = useState('');

  // Scholarship Explorer Filter State
  const [scholarshipFilter, setScholarshipFilter] = useState<string>('all');

  // Tutor Matcher Filter State
  const [tutorFilter, setTutorFilter] = useState<string>('all');
  const [liveTutors, setLiveTutors] = useState<any[]>([]);
  const [tutorsLoaded, setTutorsLoaded] = useState(false);

  // Live Listed Scholarships & Hero Auto-Scroll State
  const [liveScholarships, setLiveScholarships] = useState<any[]>([]);
  const [scholarshipSlide, setScholarshipSlide] = useState(0);
  const [tutorSlide, setTutorSlide] = useState(0);
  const [pauseScholarships, setPauseScholarships] = useState(false);
  const [pauseTutors, setPauseTutors] = useState(false);

  useEffect(() => {
    let active = true;
    const CACHE_KEY = 'eagle_landing_previews_v1';
    const CACHE_TTL_MS = 5 * 60 * 1000;

    async function loadHeroDirectoryPreviews() {
      try {
        if (typeof window !== 'undefined') {
          try {
            const cachedRaw = sessionStorage.getItem(CACHE_KEY);
            if (cachedRaw) {
              const cached = JSON.parse(cachedRaw);
              if (cached && Date.now() - Number(cached.ts || 0) < CACHE_TTL_MS) {
                setLiveTutors(cached.tutors || []);
                setLiveScholarships(cached.scholarships || []);
                setTutorsLoaded(true);
                return;
              }
            }
          } catch {}
        }

        const [tutorsRes, scholarshipsRes] = await Promise.all([
          supabase
            .from('tutors')
            .select('id, bio, subjects, hourly_rate, rating, total_reviews, is_online, is_in_person, location, education, is_verified, listing_payment_status, user:users(full_name, avatar_url, university_name, city, is_suspended, is_archived)')
            .eq('is_verified', true)
            .eq('listing_payment_status', 'paid')
            .order('rating', { ascending: false })
            .limit(12),
          supabase
            .from('scholarships')
            .select('id, name, organization, country, funding_type, degree_level, deadline, description')
            .eq('is_active', true)
            .order('deadline', { ascending: true })
            .limit(10),
        ]);
        if (!active) return;

        const tutorRows = ((tutorsRes.data as any[]) || []).filter(
          (row) => !row?.user?.is_suspended && !row?.user?.is_archived
        );
        setLiveTutors(tutorRows);

        const scholarshipRows = ((scholarshipsRes.data as any[]) || []).filter(
          (row) => Boolean(row?.id && row?.name)
        );
        setLiveScholarships(scholarshipRows);

        if (typeof window !== 'undefined') {
          try {
            sessionStorage.setItem(
              CACHE_KEY,
              JSON.stringify({ ts: Date.now(), tutors: tutorRows, scholarships: scholarshipRows })
            );
          } catch {}
        }
      } catch {
        // Ignore network fetch error on initial SSR/offline render
      } finally {
        if (active) setTutorsLoaded(true);
      }
    }
    loadHeroDirectoryPreviews();
    return () => {
      active = false;
    };
  }, []);

  // Interactive AI Demo State
  const [aiPresetIndex, setAiPresetIndex] = useState(0);
  const [isAiAnalyzing, setIsAiAnalyzing] = useState(false);
  const [aiShowResult, setAiShowResult] = useState(true);

  // FAQ Accordion State
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const stats = [
    { label: 'Scholarships Secured', value: '$4.8M+' },
    { label: 'Verified Educators', value: '100+' },
    { label: 'Visa Success Rate', value: '98%' },
    { label: 'Scholars Admitted', value: '250+' },
  ];

  const scholarships = [
    {
      id: 'turkiye-burslari',
      name: 'Türkiye Bursları Scholarship 2026',
      country: 'Turkey',
      category: 'asia',
      degreeType: 'all',
      funding: 'Fully Funded',
      coverage: '100% Tuition, Free Dormitory, Health Insurance & Monthly Stipend',
      degrees: 'Bachelor, Master & PhD',
      deadline: 'Rolling 2026',
    },
    {
      id: 'stipendium-hungaricum',
      name: 'Stipendium Hungaricum Programme',
      country: 'Hungary',
      category: 'europe',
      degreeType: 'undergrad_grad',
      funding: '100% Full Ride',
      coverage: 'Full Tuition, Free Accommodation, Medical Insurance & Monthly Living Allowance',
      degrees: 'Undergraduate & Graduate',
      deadline: 'Spring 2026',
    },
    {
      id: 'daad-germany',
      name: 'DAAD Helmut-Schmidt Programme',
      country: 'Germany',
      category: 'europe',
      degreeType: 'graduate',
      funding: 'Full Ride + German Course',
      coverage: '100% Tuition, €934/month Living Allowance, Travel Subsidy & Health Insurance',
      degrees: "Master's Degree",
      deadline: 'Summer 2026',
    },
    {
      id: 'rhodes-oxford',
      name: 'Rhodes Scholarship at Oxford',
      country: 'United Kingdom',
      category: 'usa_uk',
      degreeType: 'graduate',
      funding: 'Fully Funded + Stipend',
      coverage: '100% University Fees, Economy Flight & £18,000/yr Living Stipend',
      degrees: 'Postgraduate / Master',
      deadline: 'Autumn 2026',
    },
    {
      id: 'fulbright-usa',
      name: 'Fulbright Foreign Student Program',
      country: 'United States',
      category: 'usa_uk',
      degreeType: 'graduate',
      funding: 'Full Ride 100%',
      coverage: 'Full Tuition, Monthly Living Stipend, J-1 Visa Sponsorship & Airfare',
      degrees: "Master's & PhD",
      deadline: 'Fall 2026',
    },
    {
      id: 'csc-china',
      name: 'Chinese Government Scholarship (CSC)',
      country: 'China',
      category: 'asia',
      degreeType: 'all',
      funding: 'Fully Funded',
      coverage: 'Free University Tuition, On-Campus Dormitory & Comprehensive Medical',
      degrees: 'Undergraduate, Master & PhD',
      deadline: 'Spring 2026',
    },
    {
      id: 'gks-korea',
      name: 'Global Korea Scholarship (GKS)',
      country: 'South Korea',
      category: 'asia',
      degreeType: 'all',
      funding: 'Full Ride + Korean Training',
      coverage: 'Round-Trip Airfare, Settlement Allowance, 100% Tuition & KRW 1,000,000/mo',
      degrees: 'Bachelor, Master & PhD',
      deadline: 'Summer 2026',
    },
    {
      id: 'swedish-institute',
      name: 'Swedish Institute Scholarships (SISGP)',
      country: 'Sweden',
      category: 'europe',
      degreeType: 'graduate',
      funding: 'Full Ride + SEK 12k/mo',
      coverage: 'Full Tuition directly covered, SEK 12,000/mo living grant & Travel insurance',
      degrees: "Master's Degree",
      deadline: 'Winter 2026',
    },
  ];

  // Filtered Live Tutors
  const tutors = useMemo(() => {
    return liveTutors.map((t) => {
      const subjectsList: string[] = Array.isArray(t.subjects) ? t.subjects : [];
      const joined = subjectsList.join(' ').toLowerCase();
      let category = 'all';
      if (joined.includes('sat') || joined.includes('college')) category = 'sat';
      else if (joined.includes('math') || joined.includes('calc')) category = 'math';
      else if (joined.includes('phys') || joined.includes('chem')) category = 'physics_chem';
      else if (joined.includes('ielts') || joined.includes('english')) category = 'ielts_english';
      else if (joined.includes('grade') || joined.includes('history') || joined.includes('high')) category = 'high_school';

      const modes: string[] = [];
      if (t.is_in_person) modes.push(t.user?.city || t.location || 'Addis Ababa');
      if (t.is_online) modes.push('Online');

      return {
        id: t.id,
        name: t.user?.full_name || 'Verified Educator',
        avatarUrl: t.user?.avatar_url || null,
        subject: subjectsList.length > 0 ? subjectsList.join(', ') : 'General STEM & Academic Tutoring',
        category,
        education: t.user?.university_name || t.education || 'Verified Educator',
        rating: (Number(t.rating) || 5.0).toFixed(1),
        reviews: Number(t.total_reviews) || 0,
        rate: t.hourly_rate ? `${t.hourly_rate} ETB / hr` : 'Rate in profile',
        mode: modes.length > 0 ? modes.join(' & ') : 'Online / Flexible',
      };
    });
  }, [liveTutors]);

  const heroScholarships = useMemo(() => {
    if (liveScholarships.length > 0) {
      return liveScholarships.map((s) => ({
        id: s.id,
        href: `/scholarships/${s.id}`,
        name: s.name,
        organization: s.organization || s.country || 'International Scholarship',
        country: s.country || 'Global',
        funding: s.funding_type || 'Fully Funded',
        degree: s.degree_level || 'Undergraduate & Graduate',
        description:
          s.description ||
          'Verified international scholarship opportunity open to qualified applicants.',
        deadline: s.deadline
          ? new Date(s.deadline).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            })
          : 'Open',
      }));
    }
    return scholarships.map((s) => ({
      id: s.id,
      href: '/scholarships',
      name: s.name,
      organization: s.country,
      country: s.country,
      funding: s.funding,
      degree: s.degrees,
      description: s.coverage,
      deadline: s.deadline,
    }));
  }, [liveScholarships]);

  useEffect(() => {
    if (pauseScholarships || heroScholarships.length <= 1) return;
    const timer = setInterval(() => {
      setScholarshipSlide((prev) => (prev + 1) % heroScholarships.length);
    }, 4000);
    return () => clearInterval(timer);
  }, [pauseScholarships, heroScholarships.length]);

  useEffect(() => {
    if (pauseTutors || tutors.length <= 1) return;
    const timer = setInterval(() => {
      setTutorSlide((prev) => (prev + 1) % tutors.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [pauseTutors, tutors.length]);

  const safeScholarshipIdx =
    heroScholarships.length > 0 ? scholarshipSlide % heroScholarships.length : 0;
  const safeTutorIdx = tutors.length > 0 ? tutorSlide % tutors.length : 0;

  const stories = [
    {
      name: 'Natnael Girma',
      institution: 'University of Oxford, UK',
      scholarship: 'Rhodes Scholar',
      degree: "Master's in Computer Science",
      quote:
        'Eagle Pathway was crucial for my Oxford interview and SOP prep. Practicing with seasoned mentors gave me the exact clarity needed to win.',
      imageInitial: 'N',
    },
    {
      name: 'Bethelhem Tadesse',
      institution: 'Eötvös Loránd University, Hungary',
      scholarship: 'Stipendium Hungaricum Full Ride',
      degree: 'BSc Software Engineering',
      quote:
        'The step-by-step document vault and deadline tracker made my Hungarian application completely stress-free. Truly life-changing!',
      imageInitial: 'B',
    },
    {
      name: 'Yared Alemayehu',
      institution: 'METU, Turkey',
      scholarship: 'Türkiye Bursları Scholar',
      degree: 'BSc Mechanical Engineering',
      quote:
        'My 1-on-1 Math tutor from Eagle Pathway raised my national exam score to the top 1 percentile. That foundation made my scholarship win inevitable.',
      imageInitial: 'Y',
    },
  ];

  // AI Demo Presets
  const aiPresets = [
    {
      title: 'Informatics & AI (DAAD Germany)',
      tag: 'Engineering & Tech',
      text: 'Growing up in Addis Ababa, I witnessed how localized AI diagnostics could bridge healthcare shortages in rural clinics. At Addis Ababa University, my capstone project deployed edge-computing vision models on low-power devices. I am applying to the DAAD Helmut-Schmidt Programme in Informatics to develop decentralized biomedical systems that solve real-world African infrastructure bottlenecks.',
      score: 95,
      metrics: { content: 96, motivation: 94, structure: 95 },
      strength: 'Clear nexus between personal background in Addis Ababa, technical capstone, and target German curriculum.',
      recommendation: 'Specify 1 target research lab or professor at your chosen German university to demonstrate deep institutional research.',
    },
    {
      title: 'Pediatric Oncology (Hungary Stipendium)',
      tag: 'Medical Sciences',
      text: 'My commitment to pediatric oncology was forged while volunteering at Tikur Anbessa Specialized Hospital. Through the Stipendium Hungaricum at Semmelweis University, I seek to master next-generation immunotherapy protocols and return to establish specialized pediatric clinical trials in East Africa.',
      score: 92,
      metrics: { content: 93, motivation: 92, structure: 91 },
      strength: 'Compelling clinical volunteer experience with a high-conviction long-term return commitment.',
      recommendation: 'Highlight specific laboratory coursework (e.g. molecular biology assays) to confirm empirical readiness.',
    },
    {
      title: 'Trade & Monetary Policy (Oxford Rhodes)',
      tag: 'Economics & Law',
      text: 'African economic integration through the AfCFTA requires innovative trade finance mechanisms and monetary policy coordination. With a 3.9 GPA in Economics and experience modeling inflation telemetry at the National Bank, my goal at Oxford is to design cross-border settlement architectures for developing markets.',
      score: 97,
      metrics: { content: 98, motivation: 97, structure: 96 },
      strength: 'Superb quantitative credentials paired with macroscopic vision for continental economic infrastructure.',
      recommendation: 'Seamless statement. Pair with strong Oxford faculty citations in trade macroeconomics for maximum impact.',
    },
  ];

  // FAQ Items
  const faqs = [
    {
      question: 'Is Eagle Pathway free to create an account?',
      answer:
        'Yes! Registering an account is 100% free with no credit card required. Students can browse all 100+ global scholarships, generate initial essay drafts with Eagle AI, and search verified tutors at zero upfront cost.',
    },
    {
      question: 'How do 1-on-1 tutoring sessions work in Addis Ababa vs Online?',
      answer:
        'For in-person tutoring in Addis Ababa (available across Bole, CMC, Sarbet, Megenagna, and other sub-cities), our verified educators come directly to your home. For students elsewhere in Ethiopia or abroad, classes take place online via integrated 1-click Google Meet rooms with zero software installs required.',
    },
    {
      question: 'What payment methods are supported for tutor sessions?',
      answer:
        'We support Telebirr transfers (0932508910 — Genene). After transferring, send your screenshot on Telegram to @eagle_tutorials_services (or attach it in your portal) and our team will verify and confirm it manually.',
    },
    {
      question: 'How do parents link to their child’s account?',
      answer:
        'Parents create a dedicated Parent account and enter their child’s unique 6-character Student ID or phone number. Once linked, parents receive real-time updates on completed tutoring hours, tutor notes, and scholarship application milestones.',
    },
    {
      question: 'Can I access Eagle Pathway on Android and Web simultaneously?',
      answer:
        'Absolutely. Your account synchronizes in real time across the Web Portal (web.eaglespathway.com) and the official Eagle Pathway Android Mobile App available on Google Play. Start an application on your laptop and continue reviewing on your phone seamlessly.',
    },
    {
      question: 'How does the Eagle AI Statement of Purpose (SOP) tool work?',
      answer:
        'Eagle AI evaluates your essays against admissions rubrics from top global scholarship committees. It provides an objective 0-100 score, breaks down your essay into Content, Structure, and Motivation metrics, and suggests concrete line-by-line improvements.',
    },
  ];

  // Filtered Scholarships
  const filteredScholarships = useMemo(() => {
    return scholarships.filter((s) => {
      if (scholarshipFilter === 'all') return true;
      if (scholarshipFilter === 'undergraduate') return s.degreeType === 'all' || s.degreeType === 'undergrad_grad';
      if (scholarshipFilter === 'graduate') return s.degreeType === 'all' || s.degreeType === 'graduate' || s.degreeType === 'undergrad_grad';
      if (scholarshipFilter === 'full_ride') return s.funding.toLowerCase().includes('full');
      if (scholarshipFilter === 'europe') return s.category === 'europe';
      if (scholarshipFilter === 'usa_uk') return s.category === 'usa_uk';
      if (scholarshipFilter === 'asia') return s.category === 'asia';
      return true;
    });
  }, [scholarships, scholarshipFilter]);

  // Filtered Tutors
  const filteredTutors = useMemo(() => {
    return tutors.filter((t) => {
      if (tutorFilter === 'all') return true;
      if (tutorFilter === 'sat') return t.category === 'sat';
      if (tutorFilter === 'math') return t.category === 'math';
      if (tutorFilter === 'physics_chem') return t.category === 'physics_chem';
      if (tutorFilter === 'ielts_english') return t.category === 'ielts_english';
      if (tutorFilter === 'high_school') return t.category === 'high_school';
      return true;
    });
  }, [tutors, tutorFilter]);

  // Trigger Hero Search
  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = heroSearchQuery.trim();
    if (heroSearchType === 'scholarships') {
      router.push(`/scholarships${query ? `?search=${encodeURIComponent(query)}` : ''}`);
    } else {
      router.push(`/tutors${query ? `?search=${encodeURIComponent(query)}` : ''}`);
    }
  };

  const handleSimulateAiReview = () => {
    setIsAiAnalyzing(true);
    setAiShowResult(false);
    setTimeout(() => {
      setIsAiAnalyzing(false);
      setAiShowResult(true);
    }, 600);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 selection:bg-[#C9A84C]/30 selection:text-[#0B2A5B] pb-16 sm:pb-0">
      {/* ========================================================= */}
      {/* 1. STICKY NAVIGATION BAR */}
      {/* ========================================================= */}
      <PublicHeader isHomePage onAudienceSelect={setActiveTab} />

      {/* ========================================================= */}
      {/* 2. HERO SECTION WITH INTERACTIVE LIVE SEARCH & SHOWCASE */}
      {/* ========================================================= */}
      <section className="relative pt-6 pb-12 md:pt-8 md:pb-16 xl:pt-10 xl:pb-16 overflow-hidden bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 relative z-10 space-y-8 xl:space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 xl:gap-12 items-start lg:items-stretch">
            {/* LEFT COLUMN: Editorial Headline, Value Props, Search & CTAs */}
            <div className="lg:col-span-7 text-center lg:text-left flex flex-col justify-between space-y-5 lg:pr-4">
              {/* Eyebrow Pill */}
              <div>
                <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 text-xs font-semibold shadow-2xs">
                  <MapPin size={12} className="text-[#1E4D9B] shrink-0" />
                  <span>Addis Ababa &amp; Worldwide • Verified Academic Gateway</span>
                </div>
              </div>

              {/* Main Headline */}
              <h1 className="text-3xl sm:text-5xl xl:text-[3.5rem] font-black text-slate-900 tracking-tight leading-[1.08] max-w-3xl mx-auto lg:max-w-none lg:mx-0">
                Soar to World-Class Universities with{' '}
                <span className="text-[#1E4D9B]">
                  Expert Guidance
                </span>{' '}
                &amp; 1-on-1 Tutoring.
              </h1>

              {/* Subtitle */}
              <p className="text-sm sm:text-base xl:text-[17px] text-slate-600 max-w-2xl mx-auto lg:max-w-none lg:mx-0 leading-relaxed">
                Discover 100+ fully funded global scholarships, connect with verified educators across Addis Ababa and online, and master winning application essays with Eagle AI.
              </p>

              {/* INTERACTIVE UNIFIED HERO SEARCH BAR */}
              <div className="pt-1 max-w-2xl mx-auto lg:max-w-none lg:mx-0 w-full">
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-lg shadow-slate-200/60 p-2.5 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2 px-2">
                    <div className="flex items-center gap-1.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
                      <button
                        type="button"
                        onClick={() => setHeroSearchType('scholarships')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                          heroSearchType === 'scholarships'
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <GraduationCap size={13} />
                        <span>Scholarships</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroSearchType('tutors')}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                          heroSearchType === 'tutors'
                            ? 'bg-slate-900 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Users size={13} />
                        <span>Tutors</span>
                      </button>
                    </div>
                  </div>

                  <form onSubmit={handleHeroSearch} className="flex items-center gap-2 px-1">
                    <Search className="w-4 h-4 text-slate-400 ml-2 shrink-0" />
                    <input
                      type="text"
                      value={heroSearchQuery}
                      onChange={(e) => setHeroSearchQuery(e.target.value)}
                      placeholder={
                        heroSearchType === 'scholarships'
                          ? 'Search scholarships (e.g. Turkiye, DAAD, Hungary, Full Ride)...'
                          : 'Search tutors (e.g. SAT Math, Physics, IELTS, Chemistry)...'
                      }
                      className="flex-1 bg-transparent border-0 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-2.5"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold rounded-xl shadow-xs transition-colors shrink-0"
                    >
                      Search Now
                    </button>
                  </form>
                </div>

                {/* Quick Keyword Chips */}
                <div className="flex items-center justify-center lg:justify-start gap-1.5 flex-wrap pt-2.5 text-[11px]">
                  <span className="text-slate-400 font-medium">Popular:</span>
                  {['Türkiye Bursları', 'DAAD Germany', 'SAT Math', 'IELTS Prep', 'Stipendium Hungaricum'].map((keyword) => (
                    <button
                      key={keyword}
                      type="button"
                      onClick={() => {
                        setHeroSearchQuery(keyword);
                        if (keyword.includes('Math') || keyword.includes('IELTS')) {
                          setHeroSearchType('tutors');
                        } else {
                          setHeroSearchType('scholarships');
                        }
                      }}
                      className="px-2.5 py-1 rounded-full bg-white border border-slate-200/80 hover:border-slate-300 hover:bg-slate-100 text-slate-700 font-medium transition-colors shadow-2xs"
                    >
                      {keyword}
                    </button>
                  ))}
                </div>
              </div>

              {/* Hero Action Buttons */}
              <div className="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3 pt-1">
                <Link
                  href="/register"
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-800 shadow-sm transition-all flex items-center justify-center gap-2"
                >
                  <span>Get Started on Web</span>
                  <ArrowRight size={15} />
                </Link>

                <a
                  href="https://play.google.com/store/apps/details?id=com.eaglepathway.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-white border border-slate-200 text-slate-800 text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-all shadow-xs flex items-center justify-center gap-2"
                >
                  <Smartphone size={15} className="text-[#C9A84C]" />
                  <span className="inline-flex items-center gap-1">
                    <span>Get Android App (5.0</span>
                    <Star size={12} className="fill-amber-400 text-amber-400" />
                    <span>)</span>
                  </span>
                </a>

                <Link
                  href="/request-tutor"
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-white border border-slate-300 text-[#0B2A5B] text-xs sm:text-sm font-semibold hover:bg-slate-50 transition-all flex items-center justify-center gap-2"
                >
                  <BookOpen size={15} className="text-[#1E4D9B]" />
                  <span>Request Home Tutor</span>
                </Link>
              </div>
            </div>

            {/* RIGHT COLUMN: Auto-Scrolling Verified Scholarships & Tutors Showcase */}
            <div className="lg:col-span-5 flex">
              <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col justify-between gap-3.5 w-full min-w-0">
                {/* 1. Auto-Scrolling Verified Scholarships Carousel */}
                <div
                  className="bg-[#0B2A5B] text-white rounded-2xl p-5 shadow-xs relative overflow-hidden"
                  onMouseEnter={() => setPauseScholarships(true)}
                  onMouseLeave={() => setPauseScholarships(false)}
                >
                  <div className="flex items-center justify-between gap-2 mb-3 relative z-10">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-blue-100 text-[11px] font-bold">
                      <Globe size={12} />
                      <span>Listed Scholarships ({heroScholarships.length})</span>
                    </span>

                    {heroScholarships.length > 1 && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setScholarshipSlide(
                              (safeScholarshipIdx - 1 + heroScholarships.length) %
                                heroScholarships.length
                            )
                          }
                          className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                          aria-label="Previous scholarship"
                        >
                          <ChevronLeft size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setScholarshipSlide((safeScholarshipIdx + 1) % heroScholarships.length)
                          }
                          className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
                          aria-label="Next scholarship"
                        >
                          <ChevronRight size={13} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="overflow-hidden relative z-10">
                    <div
                      className="flex transition-transform duration-500 ease-out"
                      style={{ transform: `translateX(-${safeScholarshipIdx * 100}%)` }}
                    >
                      {heroScholarships.map((item) => (
                        <div key={item.id} className="w-full shrink-0 pr-0.5">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-[11px] font-semibold text-blue-100 bg-white/15 border border-white/15 px-2 py-0.5 rounded-full truncate max-w-[160px]">
                              {item.funding}
                            </span>
                            <span className="text-[11px] text-slate-300 truncate">
                              {item.country}
                            </span>
                          </div>
                          <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-white line-clamp-1">
                            {item.name}
                          </h3>
                          <p className="text-xs text-slate-300 mt-1 leading-relaxed line-clamp-2 min-h-[38px]">
                            {item.description}
                          </p>
                          <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-white/10">
                            <span className="text-[11px] text-slate-300 truncate">
                              {item.degree} • Deadline: <strong className="text-white">{item.deadline}</strong>
                            </span>
                            <Link
                              href={item.href}
                              className="inline-flex items-center gap-1 text-xs font-bold text-white hover:text-blue-200 shrink-0 transition-colors"
                            >
                              <span>Explore</span>
                              <ArrowRight size={13} />
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {heroScholarships.length > 1 && (
                    <div className="flex items-center justify-center gap-1.5 mt-3 relative z-10">
                      {heroScholarships.map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setScholarshipSlide(idx)}
                          aria-label={`View scholarship ${idx + 1}`}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === safeScholarshipIdx
                              ? 'w-5 bg-white'
                              : 'w-1.5 bg-white/30 hover:bg-white/50'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Auto-Scrolling Verified Tutors Directory Carousel */}
                <div
                  className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs space-y-3"
                  onMouseEnter={() => setPauseTutors(true)}
                  onMouseLeave={() => setPauseTutors(false)}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-emerald-600" />
                      <span>Verified Tutors ({tutors.length > 0 ? tutors.length : '100+'})</span>
                    </span>

                    <div className="flex items-center gap-1.5">
                      <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-bold">
                        Addis Ababa &amp; Online
                      </span>
                      {tutors.length > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setTutorSlide((safeTutorIdx - 1 + tutors.length) % tutors.length)
                            }
                            className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                            aria-label="Previous tutor"
                          >
                            <ChevronLeft size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setTutorSlide((safeTutorIdx + 1) % tutors.length)}
                            className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                            aria-label="Next tutor"
                          >
                            <ChevronRight size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {tutors.length > 0 ? (
                    <>
                      <div className="overflow-hidden">
                        <div
                          className="flex transition-transform duration-500 ease-out"
                          style={{ transform: `translateX(-${safeTutorIdx * 100}%)` }}
                        >
                          {tutors.map((tutor) => (
                            <div
                              key={tutor.id}
                              className="w-full shrink-0 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {tutor.avatarUrl ? (
                                  <img
                                    src={tutor.avatarUrl}
                                    alt={tutor.name}
                                    className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                                  />
                                ) : (
                                  <div className="w-11 h-11 rounded-full bg-[#0B2A5B] text-white font-bold text-sm flex items-center justify-center shrink-0">
                                    {tutor.name[0]}
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="font-bold text-sm text-slate-900 truncate">
                                    {tutor.name}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate">
                                    {tutor.subject}
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-amber-500 font-bold mt-0.5 truncate">
                                    <span className="inline-flex items-center gap-0.5 shrink-0">
                                      <Star size={11} fill="currentColor" />
                                      {tutor.rating}
                                    </span>
                                    <span className="text-slate-300">•</span>
                                    <span className="text-slate-700 font-semibold truncate">
                                      {tutor.rate}
                                    </span>
                                    <span className="text-slate-300 hidden sm:inline">•</span>
                                    <span className="text-slate-500 font-medium truncate hidden sm:inline">
                                      {tutor.mode}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <Link
                                href={`/tutors/${tutor.id}`}
                                className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shrink-0 transition-colors"
                              >
                                View
                              </Link>
                            </div>
                          ))}
                        </div>
                      </div>

                      {tutors.length > 1 && (
                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-center gap-1.5">
                            {tutors.map((t, idx) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => setTutorSlide(idx)}
                                aria-label={`View tutor ${idx + 1}`}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === safeTutorIdx
                                    ? 'w-5 bg-[#0B2A5B]'
                                    : 'w-1.5 bg-slate-200 hover:bg-slate-300'
                                }`}
                              />
                            ))}
                          </div>
                          <Link
                            href="/tutors"
                            className="text-[11px] font-semibold text-[#0B2A5B] hover:underline"
                          >
                            All Verified Tutors &rarr;
                          </Link>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900">
                          Screened Ethiopian Educators
                        </div>
                        <div className="text-xs text-slate-500">
                          SAT, Calculus, Physics, IELTS &amp; National Exam Specialists
                        </div>
                      </div>
                      <Link
                        href="/tutors"
                        className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shrink-0 transition-colors"
                      >
                        Browse
                      </Link>
                    </div>
                  )}
                </div>

                {/* 3. Eagle AI + Visa & Docs Quick Access */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Link
                    href="/tools/sop"
                    className="group bg-slate-50 hover:bg-amber-50/60 rounded-xl border border-slate-200/80 hover:border-amber-200 p-3.5 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                        <Wand2 size={14} className="text-[#C9A84C]" />
                        <span>Eagle AI SOP</span>
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        95/100
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Instant rubric scoring &amp; mock interview prep.
                    </p>
                  </Link>

                  <Link
                    href="/support-services"
                    className="group bg-slate-50 hover:bg-blue-50/60 rounded-xl border border-slate-200/80 hover:border-blue-200 p-3.5 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                        <BookOpen size={14} className="text-[#1E4D9B]" />
                        <span>Visa &amp; Docs</span>
                      </span>
                      <ArrowRight size={13} className="text-slate-400 group-hover:text-[#1E4D9B] transition-colors" />
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Official travel, visa &amp; support service guides.
                    </p>
                  </Link>
                </div>

                {/* 4. Open Tutor Opportunities & Partner Agencies Footer Bar */}
                <Link
                  href="/register?role=company"
                  className="group flex items-center justify-between gap-3 rounded-xl bg-slate-900/95 hover:bg-slate-900 px-4 py-3 text-white transition-all"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Users size={13} className="text-[#C9A84C]" />
                      <span>Hiring Tutors or Tutoring Agencies?</span>
                    </div>
                    <div className="text-[11px] text-slate-300 truncate">
                      Publish vacancies &amp; connect with 1,000+ tutor profiles
                    </div>
                  </div>
                  <ArrowRight size={14} className="text-[#F2D37A] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                </Link>
              </div>
            </div>
          </div>

          {/* Full-Width Anchored Social Proof Metric Counters */}
          <div className="bg-white rounded-2xl border border-slate-200/80 px-6 py-5 md:py-6 shadow-xs grid grid-cols-2 md:grid-cols-4 gap-6 md:gap-0 md:divide-x md:divide-slate-200/80 text-center">
            {stats.map((s, idx) => (
              <div key={idx} className="space-y-1 md:px-6">
                <div className="text-2xl sm:text-3xl xl:text-4xl font-black text-slate-900 tracking-tight">
                  {s.value}
                </div>
                <div className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 3. MULTI-ROLE SHOWCASE (STUDENTS • TUTORS • PARENTS) */}
      {/* ========================================================= */}
      <section id="audiences" className="py-16 md:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-10">
          <div className="text-center space-y-2 max-w-2xl mx-auto">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Tailored Ecosystem
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              One Unified Platform. Three Specialized Experiences.
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Whether you are an ambitious scholar, an expert educator, or a parent supporting your child, Eagle Pathway provides the exact tools you need.
            </p>
          </div>

          {/* Overview-Style Segmented Tab Switcher */}
          <div className="flex justify-center">
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/70 w-max">
              {[
                { id: 'students', label: 'For Students', icon: GraduationCap },
                { id: 'tutors', label: 'For Tutors', icon: BookOpen },
                { id: 'parents', label: 'For Parents', icon: Users },
              ].map((tab) => {
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      activeTab === tab.id
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <TabIcon size={14} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Tab Content */}
          <div className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-6 md:p-8 shadow-xs">
            {activeTab === 'students' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
                <div className="space-y-4">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-brand-blue border border-blue-200/60">
                    Student &amp; Scholar Experience
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                    Your Complete University &amp; Scholarship Launchpad
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Access verified global full-ride scholarships, match with educators for exam prep (SAT, IELTS, National Exams), and craft winning motivation letters with real-time AI scoring.
                  </p>

                  <div className="space-y-2.5">
                    {[
                      '100+ Fully Funded International Scholarships (Turkiye, Hungary, DAAD, USA)',
                      'Verified 1-on-1 Tutors in Addis Ababa (In-Person) or Global (Online)',
                      'Eagle AI SOP Reviewer: 100-point rubric scoring & inline rewrites',
                      'Scholarship Mock Interview Simulator with real-time audio/text grading',
                      'Visual Application Kanban Board with deadline notifications',
                    ].map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                        <CheckCircle2 size={15} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center gap-3">
                    <Link
                      href="/register"
                      className="px-5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs"
                    >
                      Create Student Account
                    </Link>
                    <Link
                      href="/scholarships"
                      className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-white"
                    >
                      Browse Scholarships
                    </Link>
                  </div>
                </div>

                {/* Student Card Mockup */}
                <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Award size={15} className="text-[#C9A84C]" />
                      <span>AI Statement of Purpose Evaluation</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      Score: 95 / 100
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50/80 rounded-lg text-xs text-slate-600 leading-relaxed italic border border-slate-100">
                    &quot;Your statement demonstrates extraordinary academic purpose. With direct bridges between your AAU capstone and decentralized biomedical engineering, this essay is highly competitive for German selection boards.&quot;
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-blue-50/50 border border-blue-100">
                      <div className="font-bold text-brand-blue">Target Country</div>
                      <div className="text-slate-500 text-[11px] mt-0.5">Germany / DAAD</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-amber-50/50 border border-amber-100">
                      <div className="font-bold text-amber-900">Application Deadline</div>
                      <div className="text-slate-500 text-[11px] mt-0.5">Closes in 24 Days</div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'tutors' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
                <div className="space-y-4">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60">
                    Educators &amp; Mentors Experience
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                    Teach Motivated Scholars &amp; Earn on Your Own Schedule
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Set your own hourly fees in ETB, receive student booking requests in Addis Ababa or teach online worldwide, and withdraw earnings directly to Telebirr or your bank account.
                  </p>

                  <div className="space-y-2.5">
                    {[
                      'Set your own hourly rate (500 – 1,500+ ETB/hr) & teaching subjects',
                      'Browse open student tutoring requests across Addis Ababa neighborhoods',
                      'Conduct interactive sessions online with built-in Google Meet rooms',
                      'Guaranteed payments: 24-hour payouts via Telebirr & bank transfers',
                      'Access free teaching toolkits, pedagogy guides, and graduate scholarship mentors',
                    ].map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                        <CheckCircle2 size={15} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center gap-3">
                    <Link
                      href="/register?role=tutor"
                      className="px-5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs"
                    >
                      Apply to Teach
                    </Link>
                  </div>
                </div>

                {/* Tutor Card Mockup */}
                <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Wallet size={15} className="text-emerald-600" />
                      <span>Tutor Earnings &amp; Wallet</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      Settled Balance
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-2xl font-bold text-slate-900 tracking-tight">7,200 ETB</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Available for instant withdrawal</div>
                    </div>
                    <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60 text-xs font-semibold">
                      Withdraw via Telebirr / Bank
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50/80 rounded-lg text-xs space-y-1.5 border border-slate-100">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Student:</span>
                      <span className="font-semibold text-slate-900">Kidist M. (Grade 12 Physics)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Next Session:</span>
                      <span className="font-semibold text-emerald-700">Tomorrow, 4:00 PM (Google Meet)</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'parents' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
                <div className="space-y-4">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/60">
                    Parent &amp; Family Experience
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
                    Full Visibility into Your Child&apos;s Academic Future
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Link your child with a simple 6-character code, monitor university applications and deadlines, book verified background-checked tutors, and access parent admissions roadmaps.
                  </p>

                  <div className="space-y-2.5">
                    {[
                      'Link children instantly using student code or phone number',
                      'Track all university and scholarship applications in real time',
                      'Monitor tutoring session attendance, hours completed, and teacher notes',
                      'Request home tutors in Addis Ababa neighborhoods with 100% verified credentials',
                      "Access Parent's Guides to SAT, university financing, and embassy visas",
                    ].map((feature, i) => (
                      <div key={i} className="flex items-start gap-2 text-xs text-slate-700">
                        <CheckCircle2 size={15} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 flex items-center gap-3">
                    <Link
                      href="/register"
                      className="px-5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs"
                    >
                      Create Parent Account
                    </Link>
                    <Link
                      href="/request-tutor"
                      className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-white"
                    >
                      Book a Tutor for Child
                    </Link>
                  </div>
                </div>

                {/* Parent Card Mockup */}
                <div className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-slate-900 text-white text-xs font-bold flex items-center justify-center">
                        M
                      </div>
                      <div>
                        <div className="font-bold text-xs text-slate-900">Michael Bekele</div>
                        <div className="text-[10px] text-slate-400">Grade 12 • St. Joseph School</div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      Linked Child
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="p-2.5 bg-slate-50/80 rounded-lg flex items-center justify-between border border-slate-100">
                      <span className="font-medium text-slate-700">Hungarian Scholarship (ELTE)</span>
                      <span className="font-bold text-brand-blue text-[11px]">Submitted</span>
                    </div>
                    <div className="p-2.5 bg-slate-50/80 rounded-lg flex items-center justify-between border border-slate-100">
                      <span className="font-medium text-slate-700">SAT Math 1-on-1 Tutoring</span>
                      <span className="font-bold text-emerald-700 text-[11px]">12 Hours Completed</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 4. INTERACTIVE "TRY EAGLE AI" LIVE DEMO WIDGET */}
      {/* ========================================================= */}
      <section id="ai-suite" className="py-16 md:py-24 bg-[#F8FAFC] text-slate-900 border-y border-slate-200">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-10">
          <div className="text-center space-y-2 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-[#0B2A5B] text-xs font-semibold border border-slate-200 shadow-2xs">
              <Sparkles size={13} className="text-[#1E4D9B]" />
              <span>Interactive Live Demo</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900">
              Test Eagle AI with Sample Statements of Purpose
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Experience instant rubric evaluation calibrated to international scholarship selection boards.
            </p>
          </div>

          {/* Interactive Playground Widget */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-200 pb-4">
              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Select Sample Preset</p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  {aiPresets.map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setAiPresetIndex(idx);
                        setAiShowResult(true);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        aiPresetIndex === idx
                          ? 'bg-[#0B2A5B] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {preset.tag}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSimulateAiReview}
                disabled={isAiAnalyzing}
                className="px-4 py-2 bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white font-semibold text-xs rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles size={14} className={isAiAnalyzing ? 'animate-spin' : ''} />
                <span>{isAiAnalyzing ? 'Evaluating Rubric…' : 'Re-Analyze with Eagle AI'}</span>
              </button>
            </div>

            {/* Content Display */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Column: Sample Essay Text */}
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">{aiPresets[aiPresetIndex].title}</span>
                  <span>108 words</span>
                </div>
                <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed font-serif italic">
                  &quot;{aiPresets[aiPresetIndex].text}&quot;
                </div>
              </div>

              {/* Right Column: AI Rubric Breakdown */}
              <div className="lg:col-span-5 bg-slate-50/70 rounded-xl p-5 border border-slate-200 space-y-4">
                {isAiAnalyzing ? (
                  <div className="py-12 text-center space-y-2">
                    <Sparkles className="w-6 h-6 animate-spin text-[#1E4D9B] mx-auto" />
                    <p className="text-xs text-slate-600 font-semibold">Running multi-metric admissions rubric evaluation…</p>
                  </div>
                ) : aiShowResult ? (
                  <>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-500 tracking-wider">Overall Score</div>
                        <div className="text-2xl font-black text-[#0B2A5B]">{aiPresets[aiPresetIndex].score} / 100</div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        Top 5% Tier
                      </span>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-600 font-medium">
                          <span>Academic Fit</span>
                          <span className="font-semibold text-slate-900">{aiPresets[aiPresetIndex].metrics.content}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-[#1E4D9B] rounded-full" style={{ width: `${aiPresets[aiPresetIndex].metrics.content}%` }} />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] text-slate-600 font-medium">
                          <span>Personal Motivation</span>
                          <span className="font-semibold text-slate-900">{aiPresets[aiPresetIndex].metrics.motivation}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-slate-700 rounded-full" style={{ width: `${aiPresets[aiPresetIndex].metrics.motivation}%` }} />
                        </div>
                      </div>
                    </div>

                    <div className="p-3 bg-emerald-50/70 rounded-lg text-[11px] space-y-1 border border-emerald-200/80">
                      <div className="font-bold text-emerald-800 flex items-center gap-1">
                        <Check size={12} />
                        <span>Key Strength</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{aiPresets[aiPresetIndex].strength}</p>
                    </div>

                    <div className="p-3 bg-white rounded-lg text-[11px] space-y-1 border border-slate-200">
                      <div className="font-bold text-[#0B2A5B] flex items-center gap-1">
                        <Sparkles size={12} className="text-[#1E4D9B]" />
                        <span>AI Polish Recommendation</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">{aiPresets[aiPresetIndex].recommendation}</p>
                    </div>
                  </>
                ) : null}
              </div>
            </div>

            {/* CTAs to AI Suite */}
            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-slate-500">Want to evaluate your own essay or practice mock interviews?</span>
              <div className="flex items-center gap-2">
                <Link
                  href="/tools/sop"
                  className="px-3.5 py-2 bg-[#0B2A5B] hover:bg-[#1E4D9B] text-white font-semibold rounded-lg transition-colors"
                >
                  Open SOP Evaluator →
                </Link>
                <Link
                  href="/tools/interview"
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold rounded-lg border border-slate-200 transition-colors"
                >
                  Mock Interview Simulator
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 5. INTERACTIVE LIVE SCHOLARSHIP DIRECTORY EXPLORER */}
      {/* ========================================================= */}
      <section id="scholarships" className="py-16 md:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Curated Global Directory
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Featured International Scholarships
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                100+ fully vetted scholarship opportunities open for Ethiopian and African applicants.
              </p>
            </div>

            <Link
              href="/scholarships"
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:underline"
            >
              <span>Explore All 100+ Listings</span>
              <ArrowRight size={13} />
            </Link>
          </div>

          {/* Interactive Scholarship Filter Chips */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {[
              { id: 'all', label: 'All Opportunities' },
              { id: 'undergraduate', label: 'Bachelor’s Degrees' },
              { id: 'graduate', label: 'Master’s & PhD' },
              { id: 'full_ride', label: '100% Fully Funded' },
              { id: 'europe', label: 'Europe', icon: Globe },
              { id: 'usa_uk', label: 'USA & UK', icon: Globe },
              { id: 'asia', label: 'Asia', icon: Globe },
            ].map((f) => {
              const FilterIcon = f.icon;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setScholarshipFilter(f.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                    scholarshipFilter === f.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/80'
                  }`}
                >
                  {FilterIcon && <FilterIcon size={12} />}
                  <span>{f.label}</span>
                </button>
              );
            })}
          </div>

          {/* Scholarship Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {filteredScholarships.map((s) => (
              <div
                key={s.id}
                className="bg-white hover:bg-slate-50/50 rounded-xl border border-slate-200/80 p-4 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2.5">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-700">
                      <MapPin size={12} className="text-slate-400 shrink-0" />
                      <span>{s.country}</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60">
                      {s.funding}
                    </span>
                  </div>

                  <h3 className="font-bold text-xs sm:text-sm text-slate-900 leading-snug mb-1.5 line-clamp-2">
                    {s.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed mb-3">
                    {s.coverage}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-400 font-medium">{s.degrees}</span>
                  <Link
                    href={`/scholarships/${s.id}`}
                    className="font-bold text-brand-blue hover:underline"
                  >
                    View Details →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 6. INTERACTIVE 1-ON-1 TUTOR MATCHER SHOWCASE */}
      {/* ========================================================= */}
      <section id="tutors" className="py-16 md:py-24 bg-slate-50/70 border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Expert 1-on-1 Mentorship
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Top-Rated Verified Educators
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Screened educators across Addis Ababa and internationally for STEM, SAT, and IELTS.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Link
                href="/request-tutor"
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs"
              >
                Request a Tutor
              </Link>
              <Link
                href="/tutors"
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-white"
              >
                Browse All Tutors
              </Link>
            </div>
          </div>

          {/* Subject Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {[
              { id: 'all', label: 'All Subjects' },
              { id: 'sat', label: 'SAT & College Prep' },
              { id: 'math', label: 'Calculus & Math' },
              { id: 'physics_chem', label: 'Physics & Chemistry' },
              { id: 'ielts_english', label: 'IELTS & English' },
              { id: 'high_school', label: 'Grade 9-12 Prep' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTutorFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  tutorFilter === f.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Tutors Grid */}
          {tutorsLoaded && filteredTutors.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center space-y-3 shadow-xs">
              <p className="text-sm font-bold text-slate-900">
                Browse Verified Tutors or Post a Request
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Sign in to explore all verified tutors or submit a parent tutoring request so matched educators can apply.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <Link
                  href="/request-tutor"
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  Request a Tutor
                </Link>
                <Link
                  href="/tutors"
                  className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  Sign In to Directory
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {filteredTutors.map((t, i) => (
                <div
                  key={t.id || i}
                  className="bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 transition-all"
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2.5">
                        {t.avatarUrl ? (
                          <img
                            src={t.avatarUrl}
                            alt={t.name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-slate-900 text-white font-bold text-sm flex items-center justify-center">
                            {t.name[0]}
                          </div>
                        )}
                        <div>
                          <h3 className="font-bold text-xs sm:text-sm text-slate-900">{t.name}</h3>
                          <div className="flex items-center gap-1 text-[11px] text-amber-500 font-bold">
                            <Star size={11} fill="currentColor" />
                            <span>{t.rating}</span>
                            <span className="text-slate-400 font-normal">
                              {t.reviews > 0 ? `(${t.reviews} reviews)` : '(Verified)'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1 mb-3 text-xs">
                      <div className="font-semibold text-slate-900">{t.subject}</div>
                      <div className="text-slate-500 text-[11px]">{t.education}</div>
                      <div className="text-slate-400 text-[11px] flex items-center gap-1 pt-0.5">
                        <MapPin size={11} /> {t.mode}
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs sm:text-sm">{t.rate}</span>
                    <Link
                      href={`/tutors/${t.id}`}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                    >
                      Book Session
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ========================================================= */}
      {/* 7. VERIFIED SUCCESS STORIES & HALL OF FAME */}
      {/* ========================================================= */}
      <section id="stories" className="py-16 md:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-10">
          <div className="text-center space-y-2 max-w-2xl mx-auto">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Hall of Fame
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Real Ethiopian Scholars. Global Success.
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Read how Ethiopian students used Eagle Pathway to unlock full-ride admissions to Oxford, Hungary, Turkey, and beyond.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {stories.map((story, i) => (
              <div
                key={i}
                className="bg-slate-50/70 rounded-xl border border-slate-200/80 p-5 flex flex-col justify-between hover:bg-white hover:border-slate-300 transition-all shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                      {story.imageInitial}
                    </div>
                    <div>
                      <h3 className="font-bold text-xs sm:text-sm text-slate-900">{story.name}</h3>
                      <div className="text-xs font-semibold text-brand-blue">{story.institution}</div>
                      <div className="text-[10px] text-slate-400">{story.degree}</div>
                    </div>
                  </div>

                  <div className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60 inline-block">
                    {story.scholarship}
                  </div>

                  <p className="text-xs text-slate-600 italic leading-relaxed">
                    &quot;{story.quote}&quot;
                  </p>
                </div>

                <div className="pt-3 mt-3 border-t border-slate-200/60 flex items-center gap-1.5 text-[11px] text-emerald-700 font-semibold">
                  <ShieldCheck size={14} />
                  <span>Verified Scholar</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 8. SIMPLE 3-STEP JOURNEY */}
      {/* ========================================================= */}
      <section className="py-16 md:py-24 bg-slate-50/70 border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-10 text-center">
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Simple 3-Step Process
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              How Eagle Pathway Works
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl p-5 border border-slate-200/80 shadow-xs space-y-2">
              <div className="w-10 h-10 rounded-full bg-slate-900 text-white font-bold text-sm flex items-center justify-center mx-auto">
                1
              </div>
              <h3 className="font-bold text-xs sm:text-sm text-slate-900">Create Free Profile</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Sign up as a Student, Tutor, or Parent in under 60 seconds with zero credit card required.
              </p>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200/80 shadow-xs space-y-2">
              <div className="w-10 h-10 rounded-full bg-brand-blue text-white font-bold text-sm flex items-center justify-center mx-auto">
                2
              </div>
              <h3 className="font-bold text-xs sm:text-sm text-slate-900">Discover &amp; Match</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Browse curated scholarships or connect with top-ranked Ethiopian tutors for exam preparation.
              </p>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200/80 shadow-xs space-y-2">
              <div className="w-10 h-10 rounded-full bg-[#1E4D9B] text-white font-bold text-sm flex items-center justify-center mx-auto">
                3
              </div>
              <h3 className="font-bold text-xs sm:text-sm text-slate-900">Master &amp; Soar</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                Refine essays with Eagle AI, ace your embassy interviews, and celebrate admission to world universities.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 9. MOBILE & WEB MULTI-EXPERIENCE SHOWCASE */}
      {/* ========================================================= */}
      <section className="py-16 md:py-24 bg-white border-b border-slate-200/80">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12">
          <div className="bg-[#0B2A5B] text-white rounded-2xl p-6 sm:p-10 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-blue-100 text-xs font-semibold border border-white/15">
                <Smartphone size={14} />
                <span>Multi-Platform Experience</span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight">
                Experience on the Web or on Your Mobile Device
              </h2>

              <p className="text-xs sm:text-sm text-blue-100/85 leading-relaxed max-w-xl">
                Stay updated on scholarship deadlines, communicate instantly with 1-on-1 tutors, and manage your admissions applications seamlessly on the web or via our native Android mobile app.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {[
                  'Real-time push alerts for urgent scholarship deadlines',
                  '1-on-1 direct in-app messaging with verified educators',
                  'Interactive Google Meet rooms on both desktop & mobile',
                  'Instant cloud synchronization across your phone & laptop',
                ].map((item, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-slate-100">
                    <CheckCircle2 size={14} className="text-blue-200 flex-shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              <div className="pt-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <a
                  href="https://play.google.com/store/apps/details?id=com.eaglepathway.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 rounded-lg bg-white hover:bg-slate-100 text-[#0B2A5B] font-bold text-xs transition-all shadow-xs flex items-center justify-center gap-2"
                >
                  <Smartphone size={16} />
                  <span>Download on Google Play</span>
                </a>

                <Link
                  href="/register"
                  className="px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-xs border border-white/20 text-center"
                >
                  Continue on Web Portal
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center">
              <div className="bg-[#071D42] border border-white/15 rounded-2xl p-5 shadow-lg max-w-sm w-full space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div className="flex items-center gap-2">
                    <Image
                      src="/brand/icon-light.svg"
                      alt="Eagle Pathway App"
                      width={24}
                      height={26}
                      className="h-[26px] w-auto object-contain"
                    />
                    <span className="font-bold text-xs text-white">Eagle Pathway Mobile</span>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-blue-100 border border-white/15">
                    Live on Play Store
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="p-2.5 bg-white/5 rounded-lg border border-white/10 flex items-center justify-between">
                    <span className="text-blue-100/80">Package:</span>
                    <span className="font-mono text-[11px] text-white">com.eaglepathway.app</span>
                  </div>
                  <div className="p-2.5 bg-white/5 rounded-lg border border-white/10 flex items-center justify-between">
                    <span className="text-blue-100/80">Ratings:</span>
                    <div className="flex items-center gap-1 text-amber-300 font-bold">
                      <Star size={11} fill="currentColor" />
                      <span>5.0 Star Rating</span>
                    </div>
                  </div>
                  <div className="p-2.5 bg-white/5 rounded-lg border border-white/10 flex items-center justify-between">
                    <span className="text-blue-100/80">Compatibility:</span>
                    <span className="text-white font-semibold">Android 8.0+ &amp; Web</span>
                  </div>
                </div>

                <a
                  href="https://play.google.com/store/apps/details?id=com.eaglepathway.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-2 rounded-lg bg-[#1E4D9B] hover:bg-[#2563EB] text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Download size={13} />
                  <span>Install From Google Play</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 10. INTERACTIVE FAQ ACCORDION */}
      {/* ========================================================= */}
      <section id="faq" className="py-16 md:py-24 bg-slate-50/70 border-b border-slate-200/80">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 space-y-8">
          <div className="text-center space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Frequently Asked Questions
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Everything You Need to Know
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Clear answers on admissions guidance, tutor booking, and payment methods.
            </p>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={idx}
                  className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden transition-all"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-bold text-xs sm:text-sm text-slate-900 hover:bg-slate-50/60 transition-colors"
                  >
                    <span>{faq.question}</span>
                    <ChevronDown
                      size={16}
                      className={`text-slate-400 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-brand-blue' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 pt-1 text-xs text-slate-600 leading-relaxed border-t border-slate-100">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 11. FINAL CONVERSION BANNER */}
      {/* ========================================================= */}
      <section className="py-16 md:py-20 bg-[#0B2A5B] text-white text-center">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
          <h2 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
            Ready to Begin Your Educational Journey?
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/85 max-w-xl mx-auto leading-relaxed">
            Join hundreds of Ethiopian scholars, certified educators, and families on Eagle Pathway today.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link
              href="/register"
              className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-white hover:bg-slate-100 text-[#0B2A5B] font-bold text-xs shadow-xs transition-colors"
            >
              Get Started Free Today
            </Link>
            <Link
              href="/login"
              className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold border border-white/20 transition-colors"
            >
              Sign In to Your Account
            </Link>
          </div>
        </div>
      </section>

      {/* ========================================================= */}
      {/* 12. COMPREHENSIVE FOOTER */}
      {/* ========================================================= */}
      <footer className="bg-[#071D42] text-white/75 py-14 text-xs border-t border-white/10">
        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Image
                src="/brand/icon-light.svg"
                alt="Eagle Pathway"
                width={26}
                height={28}
                className="h-7 w-auto object-contain"
              />
              <span className="font-bold text-white text-sm">Eagle Pathway</span>
            </div>
            <p className="text-slate-400 text-[11px] leading-relaxed">
              Empowering Ethiopian and African scholars with international university scholarships, verified 1-on-1 tutoring, and AI admissions counseling.
            </p>
          </div>

          <div>
            <h4 className="font-bold text-white text-xs uppercase tracking-wider mb-2.5">For Students</h4>
            <ul className="space-y-1.5 text-slate-400 text-[11px]">
              <li><Link href="/scholarships" className="hover:text-white">Scholarships Directory</Link></li>
              <li><Link href="/tutors" className="hover:text-white">Find a Verified Tutor</Link></li>
              <li><Link href="/request-tutor" className="hover:text-white">Post Tutor Request</Link></li>
              <li><Link href="/tools/sop" className="hover:text-white">AI SOP Reviewer</Link></li>
              <li><Link href="/tools/interview" className="hover:text-white">Mock Interview Simulator</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="font-bold text-white text-xs uppercase tracking-wider mb-2.5">For Tutors &amp; Parents</h4>
            <ul className="space-y-1.5 text-slate-400 text-[11px]">
              <li><Link href="/register?role=tutor" className="hover:text-white">Apply to Teach (Educators)</Link></li>
              <li><Link href="/login" className="hover:text-white">Tutor Portal Sign In</Link></li>
              <li><Link href="/earnings" className="hover:text-white">Tutor Earnings &amp; Payouts</Link></li>
              <li><Link href="/parent/children" className="hover:text-white">Parent Portal &amp; Child Tracking</Link></li>
              <li><Link href="/resources" className="hover:text-white">Parent Admissions Guides</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="font-bold text-white text-xs uppercase tracking-wider mb-2.5">Office &amp; Support</h4>
            <p className="text-slate-400 text-[11px] leading-relaxed mb-2">
              Addis Ababa, Ethiopia<br />
              Email: admissions@eaglespathway.com<br />
              Support: 24/7 via WhatsApp &amp; In-App Chat
            </p>
            <div className="pt-1 flex flex-col gap-2">
              <Link
                href="/login"
                className="inline-block px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold text-[11px] text-center"
              >
                Log In to Portal
              </Link>
              <a
                href="https://play.google.com/store/apps/details?id=com.eaglepathway.app"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E4D9B] hover:bg-[#2563EB] text-white font-semibold text-[11px] text-center transition-colors"
              >
                <Smartphone size={13} />
                <span>Get App on Google Play</span>
              </a>
            </div>
          </div>
        </div>

        <div className="max-w-7xl xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 xl:px-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-slate-500 text-[11px]">
          <div>&copy; {new Date().getFullYear()} Eagle Pathway Inc. All rights reserved.</div>
          <div className="flex gap-4">
            <Link href="/support-services" className="hover:text-slate-400">Visa &amp; Support Docs</Link>
            <Link href="/services" className="hover:text-slate-400">Advisory Services</Link>
            <Link href="/success-stories" className="hover:text-slate-400">Success Stories</Link>
            <Link href="/resources" className="hover:text-slate-400">Study Guides</Link>
          </div>
        </div>
      </footer>

      {/* ========================================================= */}
      {/* 13. FLOATING MOBILE BOTTOM ACTION BAR */}
      {/* ========================================================= */}
      <div className="fixed bottom-3 inset-x-3 z-40 rounded-2xl bg-white/90 backdrop-blur-xl border border-slate-200/90 px-3 py-2 flex items-center justify-around sm:hidden shadow-xl shadow-slate-900/10">
        <a
          href="#scholarships"
          className="flex flex-col items-center gap-0.5 text-slate-600 hover:text-slate-900"
        >
          <Search size={16} />
          <span className="text-[10px] font-semibold">Scholarships</span>
        </a>
        <a
          href="#tutors"
          className="flex flex-col items-center gap-0.5 text-slate-600 hover:text-slate-900"
        >
          <Users size={16} />
          <span className="text-[10px] font-semibold">Tutors</span>
        </a>
        <a
          href="#ai-suite"
          className="flex flex-col items-center gap-0.5 text-amber-600 hover:text-amber-700"
        >
          <Sparkles size={16} />
          <span className="text-[10px] font-semibold">Eagle AI</span>
        </a>
        <a
          href="https://play.google.com/store/apps/details?id=com.eaglepathway.app"
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col items-center gap-0.5 text-emerald-600 hover:text-emerald-700 font-bold"
        >
          <Download size={16} />
          <span className="text-[10px] font-bold">App</span>
        </a>
      </div>
    </div>
  );
}
