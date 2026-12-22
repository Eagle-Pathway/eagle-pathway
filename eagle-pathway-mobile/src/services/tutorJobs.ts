import { supabase } from './supabase';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { decode } from 'base64-arraybuffer';
import { getTutorMissingFields, isTutorListingActive, TUTOR_LISTING_FEE_ETB, type TutorProfileCheckRecord } from '@eagle-pathway/shared';
import type { TutorJobPost, TutorJobApplication, TutorApplication } from '../types';

const SIGNED_URL_TTL = 60 * 60;
const STORAGE_BUCKET = 'tutor-documents';

async function uploadToTutorBucket(
  userId: string,
  fileUri: string,
  fileName: string,
): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });
  const fileExt = fileName.split('.').pop() || 'jpg';
  const filePath = `${userId}/${Date.now()}_${fileName}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(filePath, decode(base64), {
      contentType: fileExt === 'pdf' ? 'application/pdf' : 'image/jpeg',
      upsert: true,
    });
  if (uploadError) throw new Error('Upload failed: ' + uploadError.message);

  return filePath;
}

async function createSignedUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL);
  if (error || !data?.signedUrl) throw new Error('Failed to generate document URL');
  return data.signedUrl;
}

export const tutorJobsService = {
  async pickDocument(): Promise<DocumentPicker.DocumentPickerResult> {
    return await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/*'],
      copyToCacheDirectory: true,
    });
  },

  // ── Tutor Applications (Profile Verification) ──

  async getTutorApplication(tutorId: string): Promise<TutorApplication | null> {
    const { data, error } = await supabase
      .from('tutor_applications')
      .select('*')
      .eq('tutor_id', tutorId)
      .maybeSingle();
    if (error) throw error;
    return data as TutorApplication | null;
  },

  async createTutorApplication(params: {
    tutorId: string;
    educationStatus: string;
    livingAddress: string;
    universityName: string;
    phoneNumber: string;
    telegramUsername: string;
    cgpa: string;
    grade10Uri?: string;
    grade10Name?: string;
    grade12Uri?: string;
    grade12Name?: string;
    transcriptUri?: string;
    transcriptName?: string;
  }): Promise<TutorApplication> {
    const uploadIfNeeded = async (uri?: string, name?: string) => {
      if (!uri || !name) return null;
      return uploadToTutorBucket(params.tutorId, uri, name);
    };
    const [grade10Path, grade12Path, transcriptPath] = await Promise.all([
      uploadIfNeeded(params.grade10Uri, params.grade10Name),
      uploadIfNeeded(params.grade12Uri, params.grade12Name),
      uploadIfNeeded(params.transcriptUri, params.transcriptName),
    ]);

    const { data, error } = await supabase
      .from('tutor_applications')
      .insert({
        tutor_id: params.tutorId,
        status: 'pending',
        grade10_result_url: grade10Path,
        grade12_result_url: grade12Path,
        transcript_url: transcriptPath,
        university_name: params.universityName,
        living_address: params.livingAddress,
        phone_number: params.phoneNumber,
        telegram_username: params.telegramUsername.replace('@', ''),
        cgpa: params.cgpa,
      })
      .select()
      .single();
    if (error) throw error;
    return data as TutorApplication;
  },

  async getDocumentSignedUrl(path: string): Promise<string> {
    return createSignedUrl(path);
  },

  // ── Tutor Job Posts ──

  async getOpenJobs(): Promise<TutorJobPost[]> {
    const ordered = supabase
      .from('tutor_job_posts')
      .select('*, company:companies(id, company_name, organization_type, logo_url, is_verified)')
      .eq('status', 'open')
      .order('created_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(50)
      : ordered);
    if (error) throw error;
    const rows = (data || []) as TutorJobPost[];
    const missingBrandingIds = Array.from(
      new Set(
        rows
          .filter((j) => j.poster_type === 'company' && j.company_id && !j.company)
          .map((j) => j.company_id as string)
      )
    );
    if (missingBrandingIds.length > 0) {
      const { data: branding } = await supabase.rpc('get_open_company_branding', {
        p_company_ids: missingBrandingIds,
      });
      if (Array.isArray(branding)) {
        const brandMap = new Map(branding.map((b: any) => [b.id, b]));
        return rows.map((j) =>
          j.poster_type === 'company' && j.company_id && !j.company
            ? { ...j, company: brandMap.get(j.company_id) || null }
            : j
        );
      }
    }
    return rows;
  },

  async getJobById(jobId: string): Promise<TutorJobPost> {
    const { data, error } = await supabase
      .from('tutor_job_posts')
      .select('*, company:companies(id, company_name, organization_type, logo_url, is_verified)')
      .eq('id', jobId)
      .single();
    if (error) throw error;
    const row = data as TutorJobPost;
    if (row.poster_type === 'company' && row.company_id && !row.company) {
      const { data: branding } = await supabase.rpc('get_open_company_branding', {
        p_company_ids: [row.company_id],
      });
      if (Array.isArray(branding) && branding[0]) {
        return { ...row, company: branding[0] };
      }
    }
    return row;
  },

  // ── Tutor Job Applications ──

  async hasApplied(jobPostId: string, userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('tutor_job_applications')
      .select('id')
      .eq('job_post_id', jobPostId)
      .eq('applicant_id', userId)
      .maybeSingle();
    if (error) throw error;
    return !!data;
  },

  async getAppliedJobIds(userId: string, jobIds: string[]): Promise<Set<string>> {
    if (!userId || jobIds.length === 0) return new Set();
    const { data, error } = await supabase
      .from('tutor_job_applications')
      .select('job_post_id')
      .eq('applicant_id', userId)
      .in('job_post_id', jobIds);
    if (error) throw error;
    return new Set((data || []).map((row: { job_post_id: string }) => row.job_post_id));
  },

  async getUserApplications(userId: string): Promise<TutorJobApplication[]> {
    const ordered = supabase
      .from('tutor_job_applications')
      .select('*, job_post:tutor_job_posts(*)')
      .eq('applicant_id', userId)
      .order('created_at', { ascending: false });
    const { data, error } = await (typeof (ordered as any)?.limit === 'function'
      ? (ordered as any).limit(50)
      : ordered);
    if (error) throw error;
    return data as TutorJobApplication[];
  },

  async getApplicationById(appId: string): Promise<TutorJobApplication> {
    const { data, error } = await supabase
      .from('tutor_job_applications')
      .select('*, job_post:tutor_job_posts(*)')
      .eq('id', appId)
      .single();
    if (error) throw error;
    return data as TutorJobApplication;
  },

  async applyForJob(params: {
    jobPostId: string;
    applicantId: string;
    educationStatus: string;
    livingAddress: string;
    universityName: string;
    phoneNumber: string;
    telegramUsername: string;
    cgpa: string;
    coverLetter?: string;
    proposedHourlyRate?: number;
    grade10Uri?: string;
    grade10Name?: string;
    grade12Uri?: string;
    grade12Name?: string;
    transcriptUri?: string;
    transcriptName?: string;
    existingGrade10Url?: string;
    existingGrade12Url?: string;
    existingTranscriptUrl?: string;
  }): Promise<TutorJobApplication> {
    let grade10Url = params.existingGrade10Url;
    let grade12Url = params.existingGrade12Url;
    let transcriptUrl = params.existingTranscriptUrl;

    const uploads: Promise<string | undefined>[] = [];
    if (params.grade10Uri && params.grade10Name) {
      uploads.push(uploadToTutorBucket(params.applicantId, params.grade10Uri, params.grade10Name).then(p => { grade10Url = p; return p; }));
    }
    if (params.grade12Uri && params.grade12Name) {
      uploads.push(uploadToTutorBucket(params.applicantId, params.grade12Uri, params.grade12Name).then(p => { grade12Url = p; return p; }));
    }
    if (params.transcriptUri && params.transcriptName) {
      uploads.push(uploadToTutorBucket(params.applicantId, params.transcriptUri, params.transcriptName).then(p => { transcriptUrl = p; return p; }));
    }
    await Promise.all(uploads);

    const hasExisting = await this.hasApplied(params.jobPostId, params.applicantId);

    const basePayload: Record<string, any> = {
      job_post_id: params.jobPostId,
      applicant_id: params.applicantId,
      education_status: params.educationStatus,
      living_address: params.livingAddress,
      university_name: params.universityName,
      phone_number: params.phoneNumber,
      telegram_username: params.telegramUsername.replace('@', ''),
      cgpa: params.cgpa,
      grade10_result_url: grade10Url || null,
      grade12_result_url: grade12Url || null,
      transcript_url: transcriptUrl || null,
      policy_agreed: true,
      policy_agreed_at: new Date().toISOString(),
    };
    if (params.coverLetter?.trim()) {
      basePayload.cover_letter = params.coverLetter.trim();
    }
    if (params.proposedHourlyRate && params.proposedHourlyRate > 0) {
      basePayload.proposed_hourly_rate = Math.round(params.proposedHourlyRate);
    }

    if (hasExisting) {
      // Preserve existing status ('pending' / 'contacted' / 'hired' / 'rejected') on profile refresh
      let { data, error } = await supabase
        .from('tutor_job_applications')
        .update(basePayload)
        .eq('job_post_id', params.jobPostId)
        .eq('applicant_id', params.applicantId)
        .select()
        .single();
      if (error && (error.code === 'PGRST204' || error.message?.includes('column'))) {
        const { cover_letter: _c, proposed_hourly_rate: _r, ...fallback } = basePayload;
        const retry = await supabase
          .from('tutor_job_applications')
          .update(fallback)
          .eq('job_post_id', params.jobPostId)
          .eq('applicant_id', params.applicantId)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      return data as TutorJobApplication;
    }

    const insertPayload: Record<string, any> = { ...basePayload, status: 'pending' };
    let { data, error } = await supabase
      .from('tutor_job_applications')
      .insert(insertPayload)
      .select()
      .single();
    if (error && (error.code === 'PGRST204' || error.message?.includes('column'))) {
      const { cover_letter: _c, proposed_hourly_rate: _r, ...fallback } = insertPayload;
      const retry = await supabase
        .from('tutor_job_applications')
        .insert(fallback)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    return data as TutorJobApplication;
  },

  // ── Profile Completion & Approval Check ──

  getTutorProfileMissingFields(
    user?: any | null,
    tutorApp?: TutorApplication | null,
    tutorProfile?: TutorProfileCheckRecord | null,
  ): string[] {
    return getTutorMissingFields(user, tutorApp, tutorProfile);
  },

  getTutorApprovalStatus(
    user?: any | null,
    tutorApp?: TutorApplication | null,
    tutorProfile?: (TutorProfileCheckRecord & { is_verified?: boolean | null; listing_payment_status?: string | null }) | null,
  ): { 
    canApply: boolean; 
    missingFields: string[]; 
    status: 'can_apply' | 'missing_fields' | 'payment_required' | 'payment_pending' | 'payment_failed' | 'pending_approval' | 'rejected'; 
    reason: string 
  } {
    const missing = this.getTutorProfileMissingFields(user, tutorApp, tutorProfile);

    if (missing.length > 0) {
      return {
        canApply: false,
        missingFields: missing,
        status: 'missing_fields',
        reason: `Please fill in your missing profile info: ${missing.join(', ')}`,
      };
    }

    if (tutorApp?.status === 'rejected') {
      return {
        canApply: false,
        missingFields: [],
        status: 'rejected',
        reason: 'Your tutor application was rejected by admin. Please contact support.',
      };
    }

    if (tutorProfile?.listing_payment_status === 'pending') {
      return {
        canApply: false,
        missingFields: [],
        status: 'payment_pending',
        reason: `Your ${TUTOR_LISTING_FEE_ETB} ETB listing fee is awaiting verification. Send your screenshot to @eagle_tutorials_services on Telegram for fast activation.`,
      };
    }

    if (tutorProfile?.listing_payment_status === 'failed') {
      return {
        canApply: false,
        missingFields: [],
        status: 'payment_failed',
        reason: `Your previous ${TUTOR_LISTING_FEE_ETB} ETB listing payment could not be verified. Please retry payment on the activation screen.`,
      };
    }

    if (!isTutorListingActive(tutorProfile)) {
      return {
        canApply: false,
        missingFields: [],
        status: 'payment_required',
        reason: `Please pay the one-time ${TUTOR_LISTING_FEE_ETB} ETB tutor registration fee to activate your listing and apply to jobs.`,
      };
    }

    return {
      canApply: true,
      missingFields: [],
      status: 'can_apply',
      reason: 'Your account is active! You can apply for jobs immediately.',
    };
  },

  isJobProfileComplete(
    user?: any | null,
    tutorApp?: TutorApplication | null,
    tutorProfile?: TutorProfileCheckRecord | null,
  ): boolean {
    const status = this.getTutorApprovalStatus(user, tutorApp, tutorProfile);
    return status.canApply;
  },
};
