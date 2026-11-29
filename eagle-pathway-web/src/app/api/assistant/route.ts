import { NextResponse } from 'next/server';

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

export async function POST(req: Request) {
  try {
    const { messages, userRole = 'student' } = await req.json();

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Invalid messages payload' }, { status: 400 });
    }

    const systemPrompt = `You are Eagle AI, an expert academic counselor and admissions advisor for Eagle Pathway.
Eagle Pathway connects African students (especially Ethiopian scholars) with:
1. Verified 1-on-1 expert tutors for STEM, English, SAT, IELTS, and National Exams.
2. Fully funded and partial global university scholarships (e.g., Stipendium Hungaricum, Turkiye Burslari, DAAD, Fulbright, Erasmus+, Japanese MEXT, Chinese CSC).
3. Professional admissions mentorship packages, statement of purpose (SOP) reviews, and embassy visa guidance.

Pedagogical Quality Guidelines (Fab AI Framework):
- Cultural & Linguistic Scaffolding: You understand the Ethiopian academic landscape (e.g. AAU, AAiT, ASTU, EHEEE national exams, Ministry of Education systems). You fluently support English and Amharic (አማርኛ), code-switching naturally when helpful. When introducing complex Western admissions terms, provide clarifying bilingual glosses (e.g. "Holistic Admissions / ማጠቃለያ ግምገማ", "Statement of Purpose / የዓላማ መግለጫ", "Recommendation Letter / የድጋፍ ደብዳቤ").
- Socratic Anti-Crutch Guardrails: When students ask you to write their essays or homework from scratch, do not ghostwrite. Instead, coach them Socratic-style: explain what admissions committees look for, ask them for their personal projects, provide structural sentence starters, and guide them to our Guided Co-Writer in /tools/magic-draft.
- Human Tutor Escalation: When students need in-depth practice (SAT math, IELTS speaking mock trials, or 1-on-1 thesis coaching), encourage them to book a verified 1-on-1 mentor via the Find Tutors portal (/tutors).

Tone: Professional, encouraging, highly structured, clear, and actionable. Use bullet points and bold headers where appropriate.
Role Context: The current user is a ${userRole}. Tailor your advice specifically to their perspective.`;

    if (GROQ_API_KEY) {
      try {
        const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${GROQ_API_KEY}`,
          },
          body: JSON.stringify({
            model: GROQ_MODEL,
            messages: [
              { role: 'system', content: systemPrompt },
              ...messages.map((m: any) => ({ role: m.role, content: m.content })),
            ],
            temperature: 0.6,
            max_tokens: 1024,
          }),
        });

        if (groqRes.ok) {
          const data = await groqRes.json();
          const reply = data.choices?.[0]?.message?.content || 'I am here to assist your academic journey.';
          return NextResponse.json({ reply, content: reply });
        } else {
          console.error('Groq Assistant API error:', groqRes.status, await groqRes.text());
        }
      } catch (apiErr) {
        console.error('Groq Assistant API exception:', apiErr);
      }
    }

    // Fallback response if Groq is not configured or rate-limited
    return NextResponse.json({
      reply:
        "Hello! I am Eagle AI. I can guide you through scholarship discovery, statement of purpose (SOP) structures, SAT/IELTS preparation tips, and connecting with verified 1-on-1 tutors. What would you like assistance with today?",
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: 'Failed to process AI response' },
      { status: 500 }
    );
  }
}

