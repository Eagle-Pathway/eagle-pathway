import { createClient } from '@supabase/supabase-js';

export interface SopInlineComment {
  paragraph_index: number;
  quote: string;
  severity: 'strength' | 'suggestion' | 'critical';
  comment: string;
  suggested_revision?: string;
}

export interface SopReview {
  score: number;
  feedback: string;
  suggestions: string[];
  inline_comments?: SopInlineComment[];
  institution_mismatch?: {
    detected: boolean;
    selected_target: string;
    detected_in_text: string;
    warning: string | null;
  };
}

export type AssistantMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const MAX_ASSISTANT_MESSAGES = 12;
const MAX_ASSISTANT_MESSAGE_CHARS = 1_000;

/**
 * Verifies the Bearer token from a Next.js API request against Supabase Auth.
 */
export async function requireAuthenticatedUser(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('Authentication required.');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase API configuration is missing.');
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error('Invalid or expired session.');
  return data.user;
}

/**
 * Normalizes and bounds AI SOP review feedback payloads before returning to clients.
 */
export function normalizeSopReview(review: SopReview) {
  const severities = new Set(['strength', 'suggestion', 'critical']);
  const inlineComments = Array.isArray(review.inline_comments)
    ? review.inline_comments
        .filter((comment) => comment && typeof comment === 'object')
        .map((comment) => ({
          paragraph_index: Math.max(0, Number(comment.paragraph_index) || 0),
          quote: String(comment.quote || '').trim().slice(0, 240),
          severity: severities.has(comment.severity) ? comment.severity : 'suggestion',
          comment: String(comment.comment || '').trim().slice(0, 600),
          suggested_revision: String(comment.suggested_revision || '').trim().slice(0, 800),
        }))
        .filter((comment) => comment.comment)
        .slice(0, 8)
    : [];

  return {
    score: Math.max(0, Math.min(100, Number(review.score) || 0)),
    feedback: review.feedback || 'Review completed.',
    suggestions: Array.isArray(review.suggestions) ? review.suggestions.slice(0, 6) : [],
    inline_comments: inlineComments,
    institution_mismatch: review.institution_mismatch,
  };
}

/**
 * Validates, sanitizes, and trims assistant chat messages.
 */
export function sanitizeAssistantMessages(input: unknown): AssistantMessage[] {
  if (!Array.isArray(input)) {
    throw new Error('Assistant messages must be an array.');
  }

  const messages = input.map((message): AssistantMessage => {
    if (!message || typeof message !== 'object') {
      throw new Error('Each assistant message must be an object.');
    }

    const role = (message as { role?: unknown }).role;
    const content = (message as { content?: unknown }).content;

    if (role !== 'user' && role !== 'assistant') {
      throw new Error('Assistant messages may only use user or assistant roles.');
    }

    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('Assistant message content is required.');
    }

    return {
      role,
      content: content.trim().slice(0, MAX_ASSISTANT_MESSAGE_CHARS),
    };
  });

  const trimmed = messages.slice(-MAX_ASSISTANT_MESSAGES);
  if (!trimmed.some((message) => message.role === 'user')) {
    throw new Error('At least one user message is required.');
  }

  return trimmed;
}
