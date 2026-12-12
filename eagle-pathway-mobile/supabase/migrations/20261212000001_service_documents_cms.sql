-- ============================================================================
-- Migration: Dynamic Admin-Managed Support Service Documents CMS
-- Creates public.service_documents table, view counter RPC, public storage
-- bucket ('support-documents'), RLS policies, and starter sample rows.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.service_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT,
  category TEXT NOT NULL DEFAULT 'Visa Support',
  country_badge TEXT,
  timeline_label TEXT,
  fee_summary TEXT,
  summary TEXT,
  content_markdown TEXT,
  external_action_label TEXT,
  external_action_url TEXT,
  file_path TEXT,
  file_name TEXT,
  file_size BIGINT,
  mime_type TEXT,
  file_url TEXT,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_documents_published_sort
  ON public.service_documents (is_published, sort_order ASC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_documents_slug
  ON public.service_documents (slug);

ALTER TABLE public.service_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_documents_public_read" ON public.service_documents;
CREATE POLICY "service_documents_public_read"
  ON public.service_documents
  FOR SELECT
  USING (is_published = TRUE);

GRANT SELECT ON public.service_documents TO anon, authenticated;

-- RPC to safely increment visitor views from the public page
CREATE OR REPLACE FUNCTION public.increment_service_document_view(p_doc_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.service_documents
  SET view_count = COALESCE(view_count, 0) + 1
  WHERE id = p_doc_id AND is_published = TRUE;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_service_document_view(UUID) TO anon, authenticated;

-- Public storage bucket for uploaded PDF / DOCX office support documents
INSERT INTO storage.buckets (id, name, public)
VALUES ('support-documents', 'support-documents', TRUE)
ON CONFLICT (id) DO UPDATE SET public = TRUE;

DROP POLICY IF EXISTS "support_documents_public_read" ON storage.objects;
CREATE POLICY "support_documents_public_read"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'support-documents');

-- ============================================================================
-- Starter Seed Rows (Editable & Deletable anytime from Admin -> Support Docs)
-- ============================================================================

INSERT INTO public.service_documents (
  slug,
  title,
  subtitle,
  category,
  country_badge,
  timeline_label,
  fee_summary,
  summary,
  content_markdown,
  external_action_label,
  external_action_url,
  is_published,
  sort_order
)
VALUES
(
  'romania-work-application-support',
  'የሮማኒያ የሥራ ማመልከቻ ድጋፍ አገልግሎት (Romania Work Application Support)',
  'Professional Work Application, Document Prep & Pre-Departure Support',
  'Work Visa Support',
  'Romania',
  'Up to 6 Months',
  '250,000 ETB Package',
  'በሮማኒያ ሥራ ለመፈለግ ለሚያመለክቱ ደንበኞች የሚሰጥ የማመልከቻ፣ የEuropass CV፣ የሰነድ ዝግጅት፣ የWork Permit እና የቪዛ መመሪያ ድጋፍ አገልግሎት።',
  E'# የሮማኒያ የሥራ ማመልከቻ ድጋፍ አገልግሎት\n\n> **ጠቃሚ ማሳሰቢያ (Important Notice):** ይህ አገልግሎት **የሥራ ማመልከቻ ድጋፍ አገልግሎት (Application Support Service)** ብቻ ነው። የሥራ ዕድል፣ የWork Permit ወይም የቪዛ ማረጋገጫ ዋስትና አይሰጥም።\n\n---\n\n## 1. የሚሰጡ የድጋፍ አገልግሎቶች (Included Support Services)\n\n- **የመጀመሪያ ግምገማ (Initial Assessment):** የደንበኛውን የሥራ ልምድ፣ ትምህርት እና ብቁነት መገምገም።\n- **የሲቪ ዝግጅት (Europass / Romania Standard CV):** በአውሮፓ/ሮማኒያ መስፈርት መሠረት ሙያዊ ሲቪ ማዘጋጀት።\n- **የማመልከቻና ሰነድ ዝግጅት:** ለተመረጡ የሥራ ዕድሎች ማመልከቻዎችንና ሰነዶችን ማደራጀት።\n- **የሂደት ክትትል (Follow-up):** የማመልከቻ ሁኔታን መከታተል እና የግንኙነት ድጋፍ መስጠት።\n- **የሥራ ቅጥር ግምገማ:** የሥራ ግብዣ (Employment Offer) ሲገኝ ቀጣይ እርምጃዎችን ማብራራት።\n- **የWork Permit እና የቪዛ መመሪያ:** አስፈላጊ የቪዛ እና የሥራ ፈቃድ ሰነዶችን ለማዘጋጀት መመሪያ መስጠት።\n- **ቅድመ-ጉዞ ድጋፍ (Pre-departure Support):** ከጉዞ በፊት አስፈላጊ መረጃዎችን መስጠት።\n\n**መደበኛ የሂደት ጊዜ (Processing Timeline):** እስከ **6 ወራት** (Up to 6 Months)\n\n---\n\n## 2. የክፍያ መዋቅር እና የተመላሽ ፖሊሲ (Payment & Refund Policy)\n\n| የክፍያ ደረጃ (Payment Stage) | መጠን (ETB) | ዓላማ እና የተመላሽ ሁኔታ (Purpose & Refund Terms) |\n|---|---|---|\n| **Pre-Screening Commitment** | **5,000 ETB** | ለቅድመ ግምገማ እና ማመልከቻ ማጣሪያ። ተስማሚ የሥራ ዕድል ካልተገኘ **100% ተመላሽ** ይደረጋል። |\n| **Stage 1 (Mandatory)** | **29,500 ETB** | ሕጋዊ ውል ሲፈረም የሚከፈል፤ ለማመልከቻና ሰነድ ዝግጅት አገልግሎት። |\n| **Stage 2** | **70,500 ETB** | የሥራ ቅጥር (Employment Offer) ከተገኘ በኋላ። ሂደቱ ካልተሳካ **100% ተመላሽ** ይደረጋል። |\n| **Stage 3** | **150,000 ETB** | ቪዛ ከጸደቀ (After Visa Approval) በኋላ። ሂደቱ ካልተሳካ **100% ተመላሽ** ይደረጋል። |\n| **ጠቅላላ ዋና ጥቅል (Total Package)** | **250,000 ETB** | የStage 1 + Stage 2 + Stage 3 ድምር። |\n\n---\n\n## 3. የሥራ ሂደት (5 Steps)\n\n1. **ኦንላይን ምዝገባ:** ከታች ባለው ኦፊሴላዊ ፎርም መመዝገብ።\n2. **ቅድመ ክፍያና ግምገማ:** 5,000 ETB እና የLegal Agreement የመጀመሪያ ክፍያ (29,500 ETB) መፈጸም።\n3. **የሰነድ ዝግጅትና ማመልከቻ:** Europass CV እና አስፈላጊ ሰነዶችን አደራጅቶ ማስገባት።\n4. **የሥራ ግብዣ እና Stage 2:** የሥራ ቅጥር ሲገኝ 70,500 ETB መፈጸም።\n5. **ቪዛ ማመልከቻ እና Stage 3:** የWork Permit እና ቪዛ ሲጸድቅ 150,000 ETB መፈጸም።\n\n---\n\n## 4. ተደጋጋሚ ጥያቄዎች (FAQs)\n\n- **ሥራ ወይም ቪዛ 100% ይገኛል?** አይደለም። ይህ የማመልከቻ ድጋፍ አገልግሎት ብቻ ነው፤ የመጨረሻ ውሳኔ የቀጣሪዎችና የኢሚግሬሽን አካላት ነው።\n- **ከ5,000 ETB በኋላ ካልተሳካ ምን ይሆናል?** ተስማሚ የሥራ ዕድል ካልተገኘ 5,000 ETB ሙሉ በሙሉ (100%) ተመላሽ ይደረጋል።\n- **ክፍያ እና ሂደት እንዴት እጀምራለሁ?** በWhatsApp `+49 152 158 28900` ወይም Telegram `@italy_premiumservice` በቀጥታ ያግኙን።',
  'ኦንላይን ይመዝገቡ (Official Romania Form)',
  'https://forms.gle/MTJHDhCqSFh4RFa99',
  TRUE,
  1
),
(
  'albania-visit-visa-evisa-tour-package',
  'የአልባኒያ የጉብኝት ቪዛ (Albania Visit Visa / E-Visa) እና የTour Package አገልግሎት',
  'E-Visa Document Audit, Portal Filing & Integral Tour Invitation Package',
  'Visit & E-Visa',
  'Albania',
  '3 Weeks',
  '650,000 ETB All-Inclusive',
  'ለአልባኒያ የጉብኝት ቪዛ (E-Visa) የሰነድ ዝግጅት፣ የ12 ወር ባንክ ስቴትመንት ኦዲት፣ የኦንላይን ፖርታል ማመልከቻ እና የተካተተ የ€200 Tour Invitation ጥቅል።',
  E'# የአልባኒያ የጉብኝት ቪዛ (Albania Visit Visa / E-Visa) እና የTour Package አገልግሎት\n\n> **የአገልግሎት ተፈጥሮ (Obligation of Means):** በኢትዮጵያ የፍትሐብሔር ሕግ አንቀጽ 1712 መሠረት የሙያዊ ትጋትና የድጋፍ አገልግሎት እንጂ የቪዛ ውሳኔ ዋስትና አይደለም። የቪዛ ውሳኔ የሚሰጠው በአልባኒያ መንግሥት ባለሥልጣናት ብቻ ነው።\n\n---\n\n## 1. የተካተቱ አገልግሎቶች (Service Scope)\n\n### ሀ) የE-Visa ሰነድ እና ፖርታል ድጋፍ\n- የጉብኝት ፕሮፋይል እና የ12 ወር የባንክ ስቴትመንት ኦዲት (Checklist & Financial Audit)።\n- የጉዞ ዓላማ መግለጫ ደብዳቤ (Cover Letter) እና የጉዞ መርሐ-ግብር (Travel Itinerary) ዝግጅት።\n- የአልባኒያ E-Visa ኦንላይን ፖርታል (Albania e-Visa Portal) ማመልከቻ መሙላትና ሰነዶችን መጫን።\n- የማመልከቻ ክትትል እና ተጨማሪ ሰነድ ሲጠየቅ ፈጣን ምላሽ መስጠት።\n\n### ለ) የተካተተ የTour Invitation ጥቅል (€200 በጥቅሉ ውስጥ የተካተተ)\n- የሆቴል ሪዘርቬሽን (Hotel Reservation)\n- የአውሮፕላን ማረፊያ አቀባበል (Airport Pickup)\n- የጉብኝት መሪነት አገልግሎት (Tour Guidance)\n\n**መደበኛ የማመልከቻ ጊዜ (Standard Processing Time):** **3 ሳምንታት** (3 Weeks)\n\n---\n\n## 2. አስፈላጊ ሰነዶች (Mandatory Client Documents)\n\n- **ትክክለኛ ፓስፖርት (Valid Passport):** ቢያንስ 6 ወር የሚያገለግል ሕጋዊ ፓስፖርት።\n- **የሥራ ወይም የንግድ ማስረጃ:** የታደሰ የንግድ ፈቃድ (Business License) ወይም ከአሠሪ ተቋም የተሰጠ ኦፊሴላዊ የሥራ ደብዳቤ (Employment Letter)።\n- **የ12 ወራት የባንክ ስቴትመንት:** ያለፉትን 12 ተከታታይ ወራት እንቅስቃሴ የሚያሳይ በባንክ የተረጋገጠ ስቴትመንት።\n- **ዝቅተኛ የመዝጊያ ቀሪ ሂሳብ:** **€6,000** (ስድስት ሺህ ዩሮ) ወይም ከዚያ በላይ ተመጣጣኝ ቀሪ ሂሳብ።\n\n---\n\n## 3. የክፍያ ደረጃዎች እና የተመላሽ ፖሊሲ (650,000 ETB All-Inclusive)\n\n| የክፍያ ደረጃ | መጠን (ETB) | ዝርዝር እና የክፍያ ጊዜ |\n|---|---|---|\n| **ክፍያ 1፦ ቅድመ ክፍያ (Prepayment)** | **100,000 ETB** | ውሉ ሲፈረምና ሂደቱ ሲጀመር የሚከፈል፤ የተካተተውን የ€200 Tour Invitation ወጪ ይሸፍናል። |\n| **ክፍያ 2፦ የመጨረሻ ክፍያ (Upon Visa Approval)** | **550,000 ETB** | የአልባኒያ E-Visa ማመልከቻው ተቀባይነት አግኝቶ ቪዛው ሲወጣ ብቻ የሚከፈል። |\n| **ጠቅላላ ክፍያ (Total Package)** | **650,000 ETB** | የE-Visa ድጋፍ + €200 Tour Package ሙሉ ድምር (የመንግሥት E-Visa ፖርታል ክፍያ ካለ በአመልካቹ ይሸፈናል)። |\n\n### የተመላሽ ፖሊሲ (Refund Policy Upon Visa Refusal)\nትክክለኛና ሕጋዊ ሰነዶች ቀርበው ቪዛው ሳይፈቀድ ቢቀር፦\n- ከተከፈለው **100,000 ETB** ቅድመ ክፍያ ላይ ለTour Organizer ድርጅቱ የተከፈለው የ**€200** ተመላሽ የማይደረግ ወጪ በወቅቱ የምንዛሬ ተመን ተቀንሶ **ቀሪው ገንዘብ ሙሉ በሙሉ ይመለሳል**።\n- አመልካቹ ቀሪውን **550,000 ETB** የመጨረሻ ክፍያ **አይከፍልም**።',
  NULL,
  NULL,
  TRUE,
  2
),
(
  'germany-chancenkarte-opportunity-card-guide',
  'የጀርመን የስራ ቪዛ እና ዕድል ካርድ (Germany Chancenkarte) አማካሪነት መመሪያ',
  'Points-Based Opportunity Card Advisory, Blocked Account & ZAB Guidance',
  'Work Visa Support',
  'Germany',
  'Initial Assessment Ready',
  'Blocked Account €6,546+ Required',
  'የጀርመን ዕድል ካርድ (Chancenkarte / Opportunity Card) ብቁነት መስፈርቶች፣ የነጥብ ስርዓት (6+ ነጥብ)፣ የብሎክድ አካውንት (€6,546 / €13,092) እና የሰነድ ዝርዝር።',
  E'# የጀርመን የስራ ቪዛ እና ዕድል ካርድ (Chancenkarte) አማካሪነት መመሪያ\n\n## 💡 የዕድል ካርድ (Chancenkarte) ምንድን ነው?\nየጀርመን ዕድል ካርድ (**Chancenkarte / Opportunity Card**) በነጥብ ስርዓት የሚሰራ ኦፊሴላዊ የስራ ፍለጋ ቪዛ ሲሆን፤ ብቁ ባለሙያዎችና የዩኒቨርሲቲ ምሩቃን ወደ ጀርመን በመግባት በቦታው ሆነው ሥራ እንዲፈልጉ የሚያስችል ሕጋዊ መንገድ ነው።\n\n---\n\n## 1. አገልግሎቱ ማንን ያካትታል? (Who May Qualify?)\n\n- **ዩኒቨርሲቲ ምሩቃን እና ባለሙያዎች:** የመጀመሪያ ዲግሪ ያላቸው።\n- **የሙያ ማሰልጠኛ (TVET):** ቢያንስ **TVET Level 4** እና ከዚያ በላይ ብቁ የሙያ ሰርተፊኬት ያላቸው።\n- **የቋንቋ ችሎታ:** የጀርመንኛ (**A1 / B1**) ወይም የእንግሊዝኛ (**IELTS General English B2**) ችሎታ ያላቸው።\n- **የነጥብ ስርዓት:** በይፋዊው የነጥብ ስርዓት ቢያንስ **6 ነጥብ** ማግኘት።\n- **የፋይናንስ አቅም:** በጀርመን ቆይታቸው ራሳቸውን መቻላቸውን ማሳየት የሚችሉ።\n\n---\n\n## 2. የብሎክድ አካውንት (Blocked Account) ዝቅተኛ መስፈርት\n\n| የቪዛ ቆይታ | በወር የሚያስፈልግ መጠን | ጠቅላላ Blocked Account |\n|---|---|---|\n| **6 ወር ቪዛ (ዝቅተኛ መስፈርት)** | €1,091 / ወር | **€6,546** |\n| **12 ወር ቪዛ** | €1,091 / ወር | **€13,092** |\n\n> **ማሳሰቢያ:** ቢያንስ ለ6 ወር የሚሆን (€6,546 ገደማ) በኢትዮጵያ ብር ማቅረብ እንደሚችሉ ማረጋገጫ ካቀረቡ፤ ዩሮ የሚገዛበትን እና በእርስዎ ስም Blocked Bank Account የሚከፈትበትን ሂደት እናመቻቻለን።\n\n---\n\n## 3. ለመጀመሪያ ግምገማ (Initial Assessment) የሚፈለጉ ሰነዶች\n\n- 📖 ትክክለኛ ፓስፖርት (**Valid Passport** — ቢያንስ 1 ዓመት የሚያገለግል)\n- 📄 የዘመነ ሲቪ (**Updated CV / Resume**)\n- 📜 የትምህርት ማስረጃዎች እና ትራንስክሪፕት (**Certificates & Transcripts**)\n- 💼 የስራ ቅጥር ደብዳቤዎች እና የስራ ልምድ ማስረጃዎች\n- 🔤 የቋንቋ ማረጋገጫ ሰርተፊኬት (**English B2** ወይም **German A1/B1**)\n- 🏛️ የዲግሪ ማወቂያ ሰነዶች (**ZAB Recognition**)\n- 💶 የብሎክድ አካውንት እና የጤና መድን ዝግጁነት (**€6,546+** ለ6 ወር)\n\n---\n\n> **⚠️ ጠቃሚ ማሳሰቢያ (Important Notice):** የዕድል ካርድ (Chancenkarte) ሥራ ለመፈለግ ወደ ጀርመን የመጓዝ ዕድል ይሰጣል እንጂ የሥራ ዋስትና አይሰጥም። የመጨረሻው የቪዛ ውሳኔ የሚሰጠው በጀርመን ባለስልጣናት ነው።',
  NULL,
  NULL,
  TRUE,
  3
),
(
  'romania-professional-application-support',
  'ስለ Romania የሙያዊ ማመልከቻ እና የሰነድ ዝግጅት ድጋፍ',
  'WorkinRomania.gov.ro Guidance & Professional Document Support',
  'Application Support',
  'Romania',
  'Custom',
  'Per Written Agreement',
  'ለሮማኒያ የሥራ እና የሙያዊ ማመልከቻዎች የCV፣ Cover Letter፣ የሰነድ ማደራጀት እና የWorkinRomania.gov.ro ኦፊሴላዊ ፖርታል አጠቃቀም መመሪያ።',
  E'# ስለ Romania የሙያዊ ማመልከቻ እና የሰነድ ዝግጅት ድጋፍ\n\n*(Professional Application & Document Support Service Category)*\n\n## አገልግሎታችን ምንን ያጠቃልላል?\nበሮማኒያ የሥራ ዕድል ለመፈለግ ለሚያመለክቱ ደንበኞች ኦፊሴላዊው የሮማኒያ መንግሥት የሥራ ፖርታል (**WorkinRomania.gov.ro**) አሠራርን ጨምሮ ሙያዊ የሰነድ ዝግጅት እና የማመልከቻ ድጋፍ እንሰጣለን፦\n\n- **CV እና Resume ዝግጅት:** ለአውሮፓ እና ለሮማኒያ ቀጣሪዎች መስፈርት የሚስማማ ሲቪ ማዘጋጀት።\n- **Application & Cover Letters:** ግልጽ እና ሙያዊ የማመልከቻ ደብዳቤዎችን መጻፍ።\n- **Document Formatting & Organization:** አስፈላጊ የትምህርት እና የሥራ ልምድ ሰነዶችን በትክክለኛ ቅርጽ ማደራጀት።\n- **General Portal Guidance:** በ `WorkinRomania.gov.ro` እና ኦፊሴላዊ ፖርታሎች ላይ እንዴት ማመልከት እንደሚቻል አጠቃላይ መመሪያ መስጠት።\n\n---\n\n> **የአገልግሎት ወሰን እና ማሳሰቢያ:** ይህ አገልግሎት አጠቃላይ የሰነድ ዝግጅትና የማመልከቻ ድጋፍ ብቻ ነው። የሥራ ቅጥር፣ የሥራ ግብዣ ወይም የቪዛ ዋስትና አይሰጥም፤ ዝርዝር ውሎች በጽሑፍ ስምምነት ይወሰናሉ።',
  NULL,
  NULL,
  TRUE,
  4
),
(
  'global-professional-application-document-support',
  'የሙያዊ ማመልከቻ እና የሰነድ ዝግጅት ድጋፍ (Global Application Support)',
  'CV/Europass, SOP, Motivation Letters & Portal Guidance for 30+ Countries',
  'Application Support',
  'Schengen, UK, US, CA, AU',
  'Custom',
  'Per Written Agreement',
  'ለSchengen (29 ሀገራት)፣ UK፣ ካናዳ፣ አሜሪካ እና አውስትራሊያ የትምህርት፣ የስኮላርሺፕ፣ የሥራ እና የሕጋዊ ጉዞ ማመልከቻዎች ሙያዊ የሰነድ ዝግጅት ድጋፍ።',
  E'# የሙያዊ ማመልከቻ እና የሰነድ ዝግጅት ድጋፍ\n\n*(Professional Application & Document Support Service Category)*\n\n## 1. የሚሰጡ አገልግሎቶች (በነጠላ ወይም በጥምረት)\n- **CV & Europass Resume Writing:** ለዩኒቨርሲቲ፣ ለስኮላርሺፕ እና ለዓለም አቀፍ ሥራዎች የሚሆን ሙያዊ ሲቪ።\n- **Motivation Letter & Statement of Purpose (SOP):** አሳማኝና የተዋቀረ የጥናት/የሥራ ዓላማ ደብዳቤ።\n- **Application & Cover Letters:** ለተለያዩ ተቋማት እና ኤምባሲዎች የሚቀርቡ መደበኛ ደብዳቤዎች።\n- **Document Formatting & Package Organization:** የማመልከቻ ሰነዶችን በሙያዊ መንገድ ማደራጀት።\n- **Online Portal Submission Guidance:** በኦንላይን የማመልከቻ ፖርታሎች ላይ ሰነዶችን በትክክል የመጫን እና የማስገባት ድጋፍ።\n\n---\n\n## 2. የሚደገፉ ሀገራት እና መዳረሻዎች (Supported Destinations)\n\n- **Schengen Area (29 ሀገራት):** ጣሊያን፣ ጀርመን፣ ፈረንሳይ፣ ፖላንድ፣ ሮማኒያ፣ ስፔን፣ ኔዘርላንድስ፣ ስዊድን፣ ኖርዌይ፣ ዴንማርክ፣ ፊንላንድ እና ሌሎች የሼንገን ሀገራት።\n- **ሌሎች ዓለም አቀፍ መዳረሻዎች:** ዩናይትድ ኪንግደም (UK)፣ ካናዳ፣ አሜሪካ (USA)፣ አውስትራሊያ እና ሌሎች ሀገራት።\n- **የሚሸፈኑ ዘርፎች:** የትምህርትና ስኮላርሺፕ፣ የሥራ ማመልከቻ እና የሕጋዊ ጉዞ ሰነድ ዝግጅት።\n\n---\n\n> **ማሳሰቢያ:** አገልግሎታችን የጽሑፍ፣ የሰነድ ዝግጅት እና የማመልከቻ ሂደት ድጋፍ ብቻ ነው፤ የመጨረሻ ውሳኔ የሚሰጠው በተጠቃሚ ተቋማትና ባለሥልጣናት ነው።',
  NULL,
  NULL,
  TRUE,
  5
)
ON CONFLICT (slug) DO NOTHING;
