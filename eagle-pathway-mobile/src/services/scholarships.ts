import { supabase } from './supabase';
import { Scholarship, Application, PackageTier, Document, DocumentType, User } from '../types';
import { evaluateScholarshipMatch, type ScholarshipMatchReport, validateCloudDocumentUrl } from '@eagle-pathway/shared';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SCHOLARSHIPS_CACHE_KEY = 'eagle_scholarships_offline_cache_v1';
const SCHOLARSHIP_DETAIL_CACHE_PREFIX = 'eagle_scholarship_detail_';
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;
const SOP_AI_API_URL = process.env.EXPO_PUBLIC_EAGLE_AI_API_URL;

export interface SOPFeedback {
  score: number;
  feedback: string;
  suggestions: string[];
  inline_comments?: SOPInlineComment[];
  institution_mismatch?: {
    detected: boolean;
    selected_target: string;
    detected_in_text: string;
    warning: string | null;
  };
}

interface SOPInlineComment {
  paragraph_index: number;
  quote: string;
  severity: 'strength' | 'suggestion' | 'critical';
  comment: string;
  hint_ladder?: {
    level1_socratic?: string;
    level2_starter?: string;
    level3_model?: string;
  };
  suggested_revision?: string;
}

function getSignableDocumentPath(document: Document): string | null {
  if (!document.file_path || document.file_path === 'cloud_link') return null;
  if (
    document.cloud_url ||
    (document.file_url &&
      document.file_url.startsWith('http') &&
      !document.file_url.includes('/storage/v1/'))
  ) {
    return null;
  }
  const path =
    document.file_path ||
    (!document.file_url?.startsWith('http') ? document.file_url : undefined);
  if (!path || path === 'cloud_link') return null;
  return path;
}

async function withSignedDocumentUrl(document: Document): Promise<Document> {
  const path = getSignableDocumentPath(document);
  if (!path) return document;

  const { data, error } = await supabase.storage
    .from('documents')
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) return document;
  return { ...document, file_path: path, file_url: data.signedUrl };
}

async function withSignedDocuments(documents: Document[]): Promise<Document[]> {
  if (!documents.length) return documents;

  const paths = Array.from(
    new Set(
      documents
        .map(getSignableDocumentPath)
        .filter((p): p is string => Boolean(p))
    )
  );
  if (paths.length === 0) return documents;

  const bucket = supabase.storage.from('documents') as any;
  if (typeof bucket?.createSignedUrls === 'function') {
    const { data, error } = await bucket.createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error || !Array.isArray(data)) return documents;

    const signedByPath = new Map<string, string>();
    for (const item of data) {
      if (item?.path && item?.signedUrl && !item?.error) {
        signedByPath.set(item.path, item.signedUrl);
      }
    }
    return documents.map((doc) => {
      const path = getSignableDocumentPath(doc);
      if (!path) return doc;
      const signedUrl = signedByPath.get(path);
      return signedUrl ? { ...doc, file_path: path, file_url: signedUrl } : doc;
    });
  }

  return Promise.all(documents.map(withSignedDocumentUrl));
}

async function withSignedApplicationDocuments(application: Application): Promise<Application> {
  if (!application.documents?.length) return application;
  const documents = await withSignedDocuments(application.documents);
  return { ...application, documents };
}

async function withSignedApplicationListDocuments(applications: Application[]): Promise<Application[]> {
  if (!applications.length) return applications;
  const allDocs = applications.flatMap((app) => app.documents || []);
  if (!allDocs.length) return applications;

  const signedDocs = await withSignedDocuments(allDocs);
  let cursor = 0;
  return applications.map((app) => {
    const count = app.documents?.length || 0;
    if (count === 0) return app;
    const docsSlice = signedDocs.slice(cursor, cursor + count);
    cursor += count;
    return { ...app, documents: docsSlice };
  });
}

async function requestSOPAI<T>(body: Record<string, unknown>): Promise<T | null> {
  if (!SOP_AI_API_URL) return null;

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return null;

  const response = await fetch(SOP_AI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(errorText || `SOP AI request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const scholarshipsService = {
  async getScholarships(filters?: {
    degreeLevel?: string;
    fundingType?: string;
    search?: string;
    limit?: number;
  }): Promise<Scholarship[]> {
    const searchTerm = filters?.search?.trim();

    try {
      if (searchTerm && typeof supabase.rpc === 'function') {
        const { data, error } = await supabase.rpc('search_scholarships', {
          p_query: searchTerm,
          p_limit: 50,
        });

        if (!error && data) return data as Scholarship[];
        console.warn('Scholarship search RPC unavailable, falling back to basic search:', error?.message);
      }

      let query = supabase
        .from('scholarships')
        .select('*')
        .eq('is_active', true);

      if (searchTerm) {
        const search = `%${searchTerm}%`;
        if (typeof query.or === 'function') {
          query = query.or(
            [
              `name.ilike.${search}`,
              `organization.ilike.${search}`,
              `country.ilike.${search}`,
              `description.ilike.${search}`,
            ].join(','),
          );
        } else {
          query = query.ilike('name', search);
        }
      }

      if (filters?.fundingType) {
        query = query.eq('funding_type', filters.fundingType);
      }

      const ordered = query.order('created_at', { ascending: false });
      const { data, error } = await (typeof (ordered as any)?.limit === 'function'
        ? (ordered as any).limit(filters?.limit ?? 100)
        : ordered);
      if (error) throw error;

      // Save to local offline cache if this was a general list fetch (no search/limit filter)
      if (!searchTerm && !filters?.limit && (!filters?.fundingType && !filters?.degreeLevel) && data && Array.isArray(data)) {
        AsyncStorage.setItem(SCHOLARSHIPS_CACHE_KEY, JSON.stringify(data)).catch(() => { });
      }

      let result = (data || []) as Scholarship[];
      if (filters?.degreeLevel && filters.degreeLevel.toLowerCase() !== 'all') {
        const targetDeg = filters.degreeLevel.toLowerCase();
        result = result.filter(s =>
          s.degree_levels && s.degree_levels.some(d => d.toLowerCase() === targetDeg)
        );
      }

      return result;
    } catch (networkError: any) {
      // Offline fallback: Attempt to serve from local AsyncStorage cache
      try {
        const cachedRaw = await AsyncStorage.getItem(SCHOLARSHIPS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as Scholarship[];
          if (Array.isArray(cached) && cached.length > 0) {
            let filtered = cached;

            if (searchTerm) {
              const lower = searchTerm.toLowerCase();
              filtered = filtered.filter(
                (s) =>
                  s.name?.toLowerCase().includes(lower) ||
                  s.organization?.toLowerCase().includes(lower) ||
                  s.country?.toLowerCase().includes(lower) ||
                  s.description?.toLowerCase().includes(lower)
              );
            }

            if (filters?.fundingType) {
              filtered = filtered.filter(s => s.funding_type === filters.fundingType);
            }

            if (filters?.degreeLevel && filters.degreeLevel.toLowerCase() !== 'all') {
              const targetDeg = filters.degreeLevel.toLowerCase();
              filtered = filtered.filter(s =>
                s.degree_levels && s.degree_levels.some(d => d.toLowerCase() === targetDeg)
              );
            }

            return filtered;
          }
        }
      } catch (cacheErr) {
        console.warn('[ScholarshipsService] Cache fallback error:', cacheErr);
      }
      throw networkError;
    }
  },

  async getOpenScholarshipsCount(): Promise<number> {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { count, error } = await supabase
        .from('scholarships')
        .select('*', { count: 'exact', head: true })
        .eq('is_active', true)
        .or(`deadline.gte.${today},deadline.is.null`);

      if (!error && typeof count === 'number' && count > 0) {
        return count;
      }

      // Fallback: count all active scholarships in catalog
      const { count: activeCount } = await supabase
        .from('scholarships')
        .select('*', { count: 'exact', head: true })
        .eq('is_active', true);

      return activeCount ?? 0;
    } catch {
      try {
        const cachedRaw = await AsyncStorage.getItem(SCHOLARSHIPS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as Scholarship[];
          if (Array.isArray(cached)) return cached.length;
        }
      } catch { }
      return 0;
    }
  },

  async getScholarshipById(id: string): Promise<Scholarship> {
    const detailKey = `${SCHOLARSHIP_DETAIL_CACHE_PREFIX}${id}`;
    try {
      const { data, error } = await supabase
        .from('scholarships')
        .select('*')
        .eq('id', id)
        .single();
      if (error) throw error;

      if (data) {
        AsyncStorage.setItem(detailKey, JSON.stringify(data)).catch(() => { });
      }
      return data as Scholarship;
    } catch (networkError: any) {
      // Offline fallback: Check specific scholarship detail cache or general list cache
      try {
        const cachedDetail = await AsyncStorage.getItem(detailKey);
        if (cachedDetail) {
          return JSON.parse(cachedDetail) as Scholarship;
        }
        const generalCache = await AsyncStorage.getItem(SCHOLARSHIPS_CACHE_KEY);
        if (generalCache) {
          const list = JSON.parse(generalCache) as Scholarship[];
          const match = list.find(s => s.id === id);
          if (match) return match;
        }
      } catch (cacheErr) {
        console.warn('[ScholarshipsService] getScholarshipById cache error:', cacheErr);
      }
      throw networkError;
    }
  },

  async createApplication(params: {
    studentId: string;
    scholarshipId: string;
    packageTier: PackageTier;
    sopContent?: string;
  }): Promise<Application> {
    const { data, error } = await supabase
      .from('applications')
      .insert({
        student_id: params.studentId,
        scholarship_id: params.scholarshipId,
        package_tier: params.packageTier,
        status: 'submitted',
        sop_content: params.sopContent || null,
        sop_draft_number: 0,
      })
      .select('*, scholarship:scholarships(*)')
      .single();
    if (error) throw error;

    await supabase
      .from('documents')
      .update({ application_id: data.id })
      .eq('user_id', params.studentId)
      .is('application_id', null);

    return data as Application;
  },

  async getStudentApplications(studentId: string): Promise<Application[]> {
    const ordered = supabase
      .from('applications')
      .select('*, scholarship:scholarships(*), consultant:users!applications_consultant_id_fkey(*), documents(*)')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(50)
      : ordered);
    if (error) throw error;
    return withSignedApplicationListDocuments(data as Application[]);
  },

  async getApplicationById(id: string): Promise<Application> {
    const { data, error } = await supabase
      .from('applications')
      .select('*, scholarship:scholarships(*), consultant:users!applications_consultant_id_fkey(*), documents(*)')
      .eq('id', id)
      .single();
    if (error) throw error;
    return withSignedApplicationDocuments(data as Application);
  },

  async updateApplicationStatus(id: string, status: Application['status']): Promise<void> {
    const { error } = await supabase
      .from('applications')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
  },

  async uploadDocument(params: {
    userId: string;
    applicationId?: string;
    documentType: DocumentType;
    cloudUrl?: string;
    textContent?: string;
    fileUri?: string;
    fileName?: string;
  }): Promise<Document> {
    // 1. Auto-cleanup previous document of this type for this user to prevent duplicates
    if (params.documentType !== 'other') {
      try {
        const query = supabase.from('documents');
        if (typeof query?.select === 'function') {
          const { data: existingDocs } = await query
            .select('id, file_path')
            .eq('user_id', params.userId)
            .eq('document_type', params.documentType);

          if (existingDocs && existingDocs.length > 0) {
            const pathsToRemove = existingDocs
              .map((doc: any) => doc.file_path)
              .filter((p: any): p is string => Boolean(p && p !== 'cloud_link'));
            if (pathsToRemove.length > 0) {
              const storageBucket = supabase.storage.from('documents') as any;
              if (typeof storageBucket?.remove === 'function') {
                await storageBucket.remove(pathsToRemove).catch(() => { });
              }
            }
            const idsToDelete = existingDocs
              .map((doc: any) => doc.id)
              .filter(Boolean);
            if (idsToDelete.length > 0) {
              try {
                const delQuery = supabase.from('documents').delete() as any;
                if (typeof delQuery?.in === 'function') {
                  await delQuery.in('id', idsToDelete);
                } else if (typeof delQuery?.eq === 'function') {
                  for (const docId of idsToDelete) {
                    await delQuery.eq('id', docId);
                  }
                }
              } catch { }
            }
          }
        }
      } catch { }
    }

    // 2. Pure Cloud Link / Text Mode (Zero Supabase Storage)
    if (params.cloudUrl || params.textContent || !params.fileUri) {
      if (params.cloudUrl) {
        const validation = validateCloudDocumentUrl(params.cloudUrl);
        if (!validation.isValid) {
          throw new Error(validation.error || 'Invalid cloud document URL.');
        }
      }

      const fileUrl = params.cloudUrl || '';
      const { data, error } = await supabase
        .from('documents')
        .insert({
          user_id: params.userId,
          application_id: params.applicationId || null,
          document_type: params.documentType,
          file_name: params.fileName || (params.cloudUrl ? 'Google Drive Link' : 'Text Credential'),
          file_path: 'cloud_link',
          file_url: fileUrl,
          cloud_url: params.cloudUrl || null,
          text_content: params.textContent || null,
          file_size: 0,
          status: 'pending',
        })
        .select()
        .single();
      if (error) throw error;
      return data as Document;
    }

    // 3. Fallback for binary file URI if provided
    const filePath = `${params.userId}/${params.documentType}/${Date.now()}_${params.fileName || 'file'}`;
    const contentType = params.fileName?.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
    const base64 = await FileSystem.readAsStringAsync(params.fileUri, { encoding: FileSystem.EncodingType.Base64 });
    const fileBytes = decode(base64);

    const { error: uploadError } = await supabase.storage
      .from('documents')
      .upload(filePath, fileBytes, { contentType, upsert: false });
    if (uploadError) throw uploadError;

    const { data: signedData, error: signedError } = await supabase.storage
      .from('documents')
      .createSignedUrl(filePath, SIGNED_URL_TTL_SECONDS);
    if (signedError) throw signedError;

    const { data, error } = await supabase
      .from('documents')
      .insert({
        user_id: params.userId,
        application_id: params.applicationId || null,
        document_type: params.documentType,
        file_name: params.fileName || 'file',
        file_path: filePath,
        file_url: signedData.signedUrl,
        cloud_url: signedData.signedUrl,
        file_size: Math.round(base64.length * 0.75),
        status: 'pending',
      })
      .select()
      .single();
    if (error) throw error;
    return data as Document;
  },

  async deleteDocument(doc: { id: string; file_path?: string | null }): Promise<void> {
    // Best-effort storage cleanup; the row deletion is what matters for the vault.
    if (doc.file_path) {
      await supabase.storage.from('documents').remove([doc.file_path]).catch(() => { });
    }
    const { error } = await supabase.from('documents').delete().eq('id', doc.id);
    if (error) throw error;
  },

  async getUserDocuments(userId: string): Promise<Document[]> {
    const ordered = supabase
      .from('documents')
      .select('*')
      .eq('user_id', userId)
      .order('uploaded_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(100)
      : ordered);
    if (error) throw error;
    return withSignedDocuments(data as Document[]);
  },

  async pickDocument(): Promise<DocumentPicker.DocumentPickerResult> {
    return await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
  },
  async updateSOPContent(applicationId: string, content: string): Promise<void> {
    const { error } = await supabase.rpc('increment_sop_draft', {
      application_id: applicationId,
      new_content: content
    });
    if (error) throw error;
  },

  async getSOPFeedback(content: string, scholarshipId?: string, studentId?: string): Promise<SOPFeedback> {
    const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;

    let scholarship: Scholarship | null = null;
    let student: User | null = null;

    if (scholarshipId) {
      const { data } = await supabase.from('scholarships').select('*').eq('id', scholarshipId).single();
      scholarship = data;
    }
    if (studentId) {
      const { data } = await supabase.from('users').select('*').eq('id', studentId).single();
      student = data;
    }

    try {
      const remoteReview = await requestSOPAI<SOPFeedback>({
        action: 'review',
        content,
        scholarship,
        student,
      });

      if (remoteReview) {
        if (scholarshipId && studentId) {
          await supabase
            .from('applications')
            .update({
              ai_feedback: {
                ...remoteReview,
                last_reviewed_at: new Date().toISOString(),
              },
              updated_at: new Date().toISOString(),
            })
            .eq('student_id', studentId)
            .eq('scholarship_id', scholarshipId);
        }

        return remoteReview;
      }
    } catch (error) {
      console.warn('Remote SOP AI unavailable, using local fallback:', error);
    }

    await new Promise(r => setTimeout(r, 600));

    const targetTitle = scholarship?.name || scholarship?.organization || '';
    const uniMatch = content.match(/\b(University of [A-Z][a-z]+|Politecnico di [A-Z][a-z]+|Universit[a-z]+ [A-Z][a-z]+|College of [A-Z][a-z]+|Institute of [A-Z][a-z]+)\b/i);
    let institutionMismatch: { detected: boolean; selected_target: string; detected_in_text: string; warning: string | null } | undefined = undefined;
    if (uniMatch && targetTitle) {
      const detectedName = uniMatch[0].trim();
      const targetNorm = targetTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
      const detectedNorm = detectedName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!targetNorm.includes(detectedNorm) && !detectedNorm.includes(targetNorm)) {
        institutionMismatch = {
          detected: true,
          selected_target: targetTitle,
          detected_in_text: detectedName,
          warning: `Critical Discrepancy: Your selected target is "${targetTitle}", but your Statement of Purpose explicitly addresses "${detectedName}". Selection committees immediately disqualify applications addressed to another institution.`,
        };
      }
    }

    if (institutionMismatch?.detected) {
      return {
        score: 45,
        feedback: `CRITICAL ALERT: Your draft addresses "${institutionMismatch.detected_in_text}", but you selected "${institutionMismatch.selected_target}". An admissions board will immediately disqualify this file. Align your target institution before submitting.`,
        institution_mismatch: institutionMismatch,
        suggestions: [
          `Correct all mentions of "${institutionMismatch.detected_in_text}" to "${institutionMismatch.selected_target}" immediately`,
          "Ensure faculty and laboratory references match the target university curriculum",
          "Re-audit draft once the institution name has been corrected"
        ],
        inline_comments: [
          {
            paragraph_index: 0,
            quote: uniMatch ? uniMatch[0] : content.slice(0, 80),
            severity: 'critical',
            comment: `CRITICAL TARGET MISMATCH: Statement explicitly addresses ${institutionMismatch.detected_in_text} instead of ${institutionMismatch.selected_target}.`,
            suggested_revision: `I am applying to ${institutionMismatch.selected_target} to advance my academic focus...`,
            hint_ladder: {
              level1_socratic: `Which institution are you actually applying to? How does referencing ${institutionMismatch.detected_in_text} appear to the admissions board of ${institutionMismatch.selected_target}?`,
              level2_starter: `Align your target: "I am applying to the postgraduate program at ${institutionMismatch.selected_target} to..."`,
              level3_model: `I am applying to ${institutionMismatch.selected_target} to advance my academic focus...`,
            }
          }
        ]
      };
    }

    if (wordCount < 150) {
      return {
        score: 35,
        feedback: "Your essay is critically short. Top-tier scholarships look for depth and personal narrative that 150 words cannot capture.",
        suggestions: [
          "Expand on your community involvement",
          "Clearly link your past academic achievements to the scholarship's mission",
          "Aim for at least 500 words to show serious commitment"
        ]
      };
    }

    const hasSpecificMatch = scholarship && scholarship.fields_of_study?.some(f =>
      content.toLowerCase().includes(f.toLowerCase()) ||
      (student?.academic_summary?.toLowerCase().includes(f.toLowerCase()))
    );

    if (!hasSpecificMatch && scholarship) {
      return {
        score: 65,
        feedback: "Your writing is good, but it lacks specific alignment with the scholarship's focus areas.",
        suggestions: [
          `Explicitly mention how your goals align with ${scholarship.organization}'s vision`,
          "Use keywords related to your field of study more proactively",
          "Ensure your academic summary reflects the requirements mentioned in the scholarship description"
        ]
      };
    }

    return {
      score: 88,
      feedback: "Highly Competitive! You've successfully integrated your personal goals with the scholarship's requirements. The narrative is compelling and professional.",
      suggestions: [
        "Include a more specific example of a leadership challenge you've overcome",
        "Refine the transition between your academic history and future career goals",
        "Excellent match—proceed to final proofreading"
      ]
    };
  },

  async getRecommendedScholarships(userId: string): Promise<(Scholarship & { matchScore?: number; matchReason?: string; matchReport?: ScholarshipMatchReport })[]> {
    try {
      const { data: user } = await supabase.from('users').select('*').eq('id', userId).single();
      if (!user) return [];

      let scholarships: Scholarship[] = [];
      const recQuery = supabase
        .from('scholarships')
        .select(
          'id, name, organization, country, country_flag, degree_levels, funding_type, funding_details, deadline, fields_of_study, min_gpa, min_gpa_max, image_url, is_active, source_status, verified_at, created_at, eligible_nationalities_mode, eligible_countries, eligible_regions, broad_field, specific_field, related_fields, gpa_requirement_type, work_exp_required, work_exp_min_years, english_test_required, requires_ielts, ielts_min, accepts_english_medium, english_medium_accepted, tuition_coverage, stipend_provided, application_status, target_departments'
        )
        .eq('is_active', true);
      const { data, error } = await (typeof (recQuery as any)?.limit === 'function'
        ? (recQuery as any).limit(200)
        : recQuery);

      if (error) {
        throw error;
      } else if (data) {
        scholarships = data as Scholarship[];
      }

      const scored = scholarships.map(sch => {
        const matchReport = evaluateScholarshipMatch(user as any, sch);

        // Extract top positive reason
        let matchReason = matchReport.summaryBadges[0]?.text || 'Academic Match';
        if (matchReport.softFactors.length > 0) {
          const topFactor = [...matchReport.softFactors].sort((a, b) => b.score - a.score)[0];
          if (topFactor && topFactor.score >= 70) {
            matchReason = `${topFactor.name} (${topFactor.score}%)`;
          }
        }

        return {
          ...sch,
          matchScore: matchReport.overallScore,
          matchReason,
          matchReport,
        };
      });

      return scored
        .filter(s => s.matchReport.eligibilityStatus !== 'not_eligible' && (s.matchScore || 0) >= 40)
        .sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0))
        .slice(0, 10);
    } catch (networkError) {
      // Offline fallback: Use cached scholarships if available
      try {
        const cachedRaw = await AsyncStorage.getItem(SCHOLARSHIPS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as Scholarship[];
          if (Array.isArray(cached) && cached.length > 0) {
            return cached.slice(0, 10).map(s => ({
              ...s,
              matchScore: 90,
              matchReason: 'Saved Offline Match',
              matchReport: {
                overallScore: 90,
                academicScore: 90,
                eligibilityStatus: 'eligible',
                summaryBadges: [{ text: 'Offline Catalog', type: 'match' }],
                softFactors: [],
                eligibleCount: 3,
                totalCriteria: 3,
                feedback: ['Viewing cached scholarship match.'],
              } as any,
            }));
          }
        }
      } catch { }
      return [];
    }
  },

  async generateMagicSOP(
    student: User,
    scholarship?: Partial<Scholarship> | null,
    coWriteSections?: { hookNotes?: string; academicNotes?: string; institutionNotes?: string; impactNotes?: string }
  ): Promise<string> {
    try {
      const remoteDraft = await requestSOPAI<{ draft: string }>({
        action: 'draft',
        writingMode: coWriteSections ? 'co_writer' : 'instant',
        coWriteSections,
        student,
        scholarship: scholarship as Scholarship,
      });

      if (remoteDraft?.draft) return remoteDraft.draft;
    } catch (error) {
      console.warn('Remote SOP draft unavailable, using local fallback:', error);
    }

    await new Promise(r => setTimeout(r, 800));

    const name = student?.full_name || 'Applicant';
    const gradeLevel = student?.grade_level || 'Undergraduate';
    const gpaStr = student?.gpa ? `${student.gpa}${student.gpa_max ? `/${student.gpa_max}` : ''}` : '3.5';
    const subjects = (student?.interested_subjects && student.interested_subjects.length > 0)
      ? student.interested_subjects.join(', ')
      : (student?.target_departments && student.target_departments.length > 0)
        ? student.target_departments.join(', ')
        : 'Academic Excellence & Innovation';
    const targetDegree = student?.target_degree_level || 'Degree Program';
    const targetCountry = (student?.target_countries && student.target_countries.length > 0)
      ? student.target_countries.join(', ')
      : scholarship?.country || 'International Studies';

    const scholarshipTitle = scholarship?.name || 'Academic Scholarship Program';
    const orgName = scholarship?.organization || 'Scholarship Committee';

    if (coWriteSections) {
      return `STATEMENT OF PURPOSE (CO-WRITTEN SCHOLAR DRAFT)

1. INTELLECTUAL HOOK & PROBLEM STATEMENT
${coWriteSections.hookNotes || `Across Ethiopia and emerging African economies, specialized academic expertise in ${subjects} is vital to solve pressing infrastructure bottlenecks.`} As an aspiring ${targetDegree} candidate, I am applying for ${scholarshipTitle} with ${orgName} to bridge the gap between academic research and scalable community impact.

2. ACADEMIC FOUNDATION & CAPSTONE EXPERIENCE
${coWriteSections.academicNotes || `During my studies (${gradeLevel}, GPA: ${gpaStr}), I developed advanced empirical and analytical competencies in ${subjects}. My capstone research and practical lab projects validated my capacity to conduct rigorous postgraduate inquiry.`}

3. TARGET INSTITUTION & RESEARCH ALIGNMENT
${coWriteSections.institutionNotes || `The advanced research laboratories and renowned faculty at ${scholarshipTitle} provide the ideal environment for my academic plan. Studying in ${targetCountry} will equip me with specialized global methodologies directly applicable to my domain.`}

4. KNOWLEDGE TRANSFER & FUTURE IMPACT IN ETHIOPIA
${coWriteSections.impactNotes || `Upon graduation, I will return to Ethiopia to integrate these advanced methodologies into our regional institutions, mentor emerging African scholars, and establish enduring academic bridges.`}

Sincerely,
${name}`;
    }

    const summary = student?.academic_summary
      ? `My academic highlights: "${student.academic_summary}".`
      : `Throughout my academic journey, I have maintained high standards of academic rigor, curiosity, and proactive engagement.`;

    const goals = student?.career_goals
      ? `My long-term ambition is: "${student.career_goals}".`
      : `My long-term goal is to leverage my skills to create meaningful social and economic impact in my community.`;

    return `STATEMENT OF PURPOSE (INSPIRATIONAL STARTER OUTLINE)

1. INTRODUCTION & MOTIVATION
My name is ${name}. As a ${gradeLevel} student (GPA: ${gpaStr}) aspiring to pursue a ${targetDegree} in ${subjects}, I am writing to express my strong commitment to applying for the ${scholarshipTitle} with ${orgName}.

2. ACADEMIC BACKGROUND & QUALIFICATIONS
${summary} My focus on ${subjects} has provided me with a strong foundation to excel in advanced studies.

3. ALIGNMENT WITH SCHOLARSHIP VISION
${scholarship?.description ? `The core mission—${scholarship.description.slice(0, 110)}...—directly aligns with my commitment to personal and professional development.` : `This opportunity represents a major stepping stone for my academic journey.`}

4. FUTURE GOALS & COMMUNITY IMPACT
${goals} Studying in ${targetCountry} will give me the global perspective and advanced skills needed to achieve this vision.

5. CONCLUSION
Thank you for reviewing my application. I look forward to contributing to the scholar community.

Sincerely,
${name}`;
  },

  /**
   * Unified query to fetch user application history.
   */
  async getUserApplications(userId: string): Promise<Application[]> {
    const ordered = supabase
      .from('applications')
      .select('*, scholarship:scholarships(*), documents(*)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(50)
      : ordered);

    if (error) {
      console.error('Error fetching user applications:', error.message);
      return [];
    }

    return withSignedApplicationListDocuments(data as Application[]);
  },

  /**
   * Submit a community-suggested scholarship for admin moderation and verification.
   * Saved strictly as is_active: false and verification_status: 'under_review'.
   */
  async submitScholarship(payload: {
    name: string;
    organization: string;
    country: string;
    host_country?: string;
    country_flag?: string;
    funding_details: string;
    funding_type?: string;
    deadline: string;
    degree_levels?: string[];
    broad_field?: string;
    specific_field?: string;
    fields_of_study?: string[];
    min_gpa?: number;
    website_url?: string;
    application_url?: string;
    description: string;
    requirements?: string[];
    submission_notes?: string;
    tuition_coverage?: string;
    stipend_provided?: boolean;
    stipend_monthly_amount?: number;
    stipend_currency?: string;
    accommodation_coverage?: string;
    travel_allowance?: boolean;
    nationality_restriction_type?: string;
    eligible_countries?: string[];
    requires_cv?: boolean;
    requires_motivation_letter?: boolean;
    requires_degree_certificate?: boolean;
    requires_transcript?: boolean;
    requires_passport?: boolean;
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const { data: { user } } = await supabase.auth.getUser();

      const insertData: Record<string, any> = {
        name: payload.name,
        organization: payload.organization,
        country: payload.country || payload.host_country || 'Global',
        country_flag: payload.country_flag || 'INTL',
        funding_details: payload.funding_details || 'Scholarship Opportunity',
        funding_type: payload.funding_type || 'fully_funded',
        deadline: payload.deadline,
        degree_levels: payload.degree_levels || ['masters'],
        broad_field: payload.broad_field || 'All Fields',
        specific_field: payload.specific_field || 'All Disciplines',
        fields_of_study: payload.fields_of_study || [payload.broad_field || 'General'],
        min_gpa: payload.min_gpa || 3.0,
        min_gpa_max: 4.0,
        website_url: payload.website_url || null,
        application_url: payload.application_url || null,
        description: payload.description || 'Community suggested scholarship.',
        requirements: payload.requirements || ['See official website for full requirements'],
        benefits: { 'funding': payload.funding_details || 'See official site' },

        // Structured Benefits
        tuition_coverage: payload.tuition_coverage || 'full',
        stipend_provided: payload.stipend_provided ?? false,
        stipend_monthly_amount: payload.stipend_monthly_amount || null,
        stipend_currency: payload.stipend_currency || 'USD',
        accommodation_coverage: payload.accommodation_coverage || 'none',
        travel_allowance: payload.travel_allowance ?? false,

        // Geo & Nationalities
        nationality_restriction_type: payload.nationality_restriction_type || 'all',
        eligible_countries: payload.eligible_countries || [],

        // Document requirements
        requires_cv: payload.requires_cv ?? false,
        requires_motivation_letter: payload.requires_motivation_letter ?? false,
        requires_degree_certificate: payload.requires_degree_certificate ?? false,
        requires_transcript: payload.requires_transcript ?? false,
        requires_passport: payload.requires_passport ?? false,

        // Submitter & Verification Status (STRICTLY INACTIVE & UNDER REVIEW)
        is_active: false,
        verification_status: 'under_review',
        source_status: 'unverified',
        confidence_score: 50,
        submitted_by_user_id: user?.id || null,
        submitted_by_email: user?.email || null,
        submission_notes: payload.submission_notes || null,
      };

      const { data, error } = await supabase
        .from('scholarships')
        .insert([insertData])
        .select()
        .single();

      if (error) {
        return { success: false, error: error.message };
      }

      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to submit scholarship' };
    }
  },
};





