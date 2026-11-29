import { NextResponse } from 'next/server';

const GROQ_API_KEY = process.env.GROQ_API_KEY;
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';

function heuristicSopEvaluation(sopContent: string, scholarshipName: string) {
  const wordCount = sopContent.trim().split(/\s+/).length;
  const textLower = sopContent.toLowerCase();

  // Heuristic Institution Mismatch Detection
  let institutionMismatch: {
    detected: boolean;
    selected_target: string;
    detected_in_text: string;
    warning: string | null;
  } = {
    detected: false,
    selected_target: scholarshipName || '',
    detected_in_text: '',
    warning: null,
  };

  const uniMatch = sopContent.match(/\b(University of [A-Z][a-z]+|Politecnico di [A-Z][a-z]+|Universit[a-z]+ [A-Z][a-z]+|College of [A-Z][a-z]+|Institute of [A-Z][a-z]+)\b/i);
  if (uniMatch && scholarshipName && scholarshipName !== '__custom__') {
    const detectedName = uniMatch[0].trim();
    const targetNorm = scholarshipName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const detectedNorm = detectedName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!targetNorm.includes(detectedNorm) && !detectedNorm.includes(targetNorm)) {
      institutionMismatch = {
        detected: true,
        selected_target: scholarshipName,
        detected_in_text: detectedName,
        warning: `Critical Discrepancy: Your selected target program is "${scholarshipName}", but your Statement of Purpose explicitly addresses "${detectedName}". Selection committees immediately disqualify applications addressed to another institution.`,
      };
    }
  }

  const clichesFound = [];
  if (textLower.includes('ever since i was a child') || textLower.includes('from a young age')) {
    clichesFound.push({
      phrase: 'Ever since I was a child / from a young age',
      reason: 'Overused childhood trope that admissions boards encounter thousands of times.',
      recommended_fix: 'Open directly with the specific intellectual challenge or real-world problem that sparked your commitment.',
    });
  }
  if (textLower.includes('fast-paced world') || textLower.includes('in today\'s world') || textLower.includes('ever-evolving world')) {
    clichesFound.push({
      phrase: "In today's fast-paced / ever-evolving world",
      reason: 'Filler phrasing that consumes precious character count without saying anything personal.',
      recommended_fix: 'State the exact technological or socio-economic bottleneck your degree addresses.',
    });
  }
  if (textLower.includes('beacon of hope') || textLower.includes('dream come true')) {
    clichesFound.push({
      phrase: 'Beacon of hope / dream come true',
      reason: 'Overly emotional melodrama that signals lack of practical academic preparation.',
      recommended_fix: 'Replace emotional generalities with verifiable coursework, research tools, or technical projects.',
    });
  }

  const hasFacultyFocus = /\b(faculty|professor|laboratory|curriculum|module|coursework|research group|thesis|advisor)\b/i.test(sopContent);
  const hasImpactFocus = /\b(ethiopia|community|return|impact|development|infrastructure|policy|knowledge transfer|industry)\b/i.test(sopContent);

  const baseScore = Math.min(88, Math.max(50, Math.round(52 + (wordCount / 600) * 30)));
  const penalty = clichesFound.length * 4 + (institutionMismatch.detected ? 25 : 0);
  const bonus = (hasFacultyFocus ? 5 : 0) + (hasImpactFocus ? 5 : 0);
  const score = institutionMismatch.detected ? Math.min(58, Math.max(40, baseScore - penalty)) : Math.min(95, Math.max(45, baseScore - penalty + bonus));

  const verdict = institutionMismatch.detected
    ? 'Probable Board Rejection'
    : score >= 82
    ? 'Likely Interview / Finalist'
    : score >= 68
    ? 'Competitive Pool (Borderline)'
    : 'Probable Board Rejection';

  const inlineComments: any[] = [];
  if (institutionMismatch.detected) {
    inlineComments.push({
      quote: uniMatch ? uniMatch[0] : sopContent.slice(0, 80),
      severity: 'critical',
      comment: `CRITICAL TARGET MISMATCH: Your statement explicitly names "${institutionMismatch.detected_in_text}", but your selected target is "${institutionMismatch.selected_target}". In real admissions audits, this is an instant disqualification.`,
      hint_ladder: {
        level1_socratic: `Which institution are you actually applying to? How does referencing ${institutionMismatch.detected_in_text} appear to the admissions board of ${institutionMismatch.selected_target}?`,
        level2_starter: `Ensure correct institutional alignment: "I am applying to the degree program at ${institutionMismatch.selected_target} to..."`,
        level3_model: `I am applying to the graduate program at ${institutionMismatch.selected_target} to advance my academic focus...`,
      },
      suggested_revision: `I am applying to the graduate program at ${institutionMismatch.selected_target} to advance my academic focus...`,
    });
  }

  inlineComments.push({
    quote: sopContent.slice(0, 90).trim() + '...',
    severity: 'suggestion',
    comment: 'Hook the admissions committee immediately with the core problem you want to solve rather than biographical background.',
    hint_ladder: {
      level1_socratic: 'What specific technological, economic, or scientific challenge originally sparked your academic drive?',
      level2_starter: 'Frame the core problem immediately: "In addressing the critical challenge of [X] in [Region/Field], I determined that..."',
      level3_model: 'Ground your opening paragraph in the specific engineering or research challenge you are passionate about.',
    },
    suggested_revision: 'Ground your opening paragraph in the specific engineering or research challenge you are passionate about.',
  });

  return {
    score,
    verdict,
    institution_mismatch: institutionMismatch,
    rubrics: {
      academicAlignment: institutionMismatch.detected ? 25 : (hasFacultyFocus ? Math.min(92, score + 4) : Math.max(48, score - 8)),
      narrativeOriginality: Math.max(40, 85 - clichesFound.length * 15),
      homeCountryImpact: hasImpactFocus ? Math.min(94, score + 6) : Math.max(45, score - 10),
      structuralClarity: Math.min(90, Math.max(55, Math.round(score))),
    },
    feedback: institutionMismatch.detected
      ? `CRITICAL ALERT: Your personal statement is addressed to "${institutionMismatch.detected_in_text}", but you selected "${institutionMismatch.selected_target}". An admissions board will immediately disqualify this file. Align your target institution before submitting.`
      : `Your personal statement demonstrates authentic dedication toward ${scholarshipName || 'international study'}. To move from the competitive pool into the unanimous selection tier, anchor your narrative in specific faculty laboratories and quantify your past undergraduate accomplishments.`,
    committee_concerns: [
      institutionMismatch.detected ? `Severe administrative failure: Draft addressed to ${institutionMismatch.detected_in_text} instead of ${institutionMismatch.selected_target}.` : (hasFacultyFocus ? 'Verify that mentioned coursework aligns with degree prerequisites.' : 'Fails to name specific faculty advisors, courses, or labs at the destination university.'),
      hasImpactFocus ? 'Strengthen post-graduation timeline: specify the exact ministry, NGO, or sector you will join.' : 'Weak knowledge transfer plan: does not explicitly detail how you will return value to your home community.',
      clichesFound.length > 0 ? 'Contains overused narrative formulas that dilute intellectual seriousness.' : 'Ensure accomplishments cite metrics (percentages, team sizes, project scale).',
    ],
    cliches_detected: clichesFound,
    strengths: [
      'Passionate articulation of your field and academic drive.',
      'Clear personal backstory contextualizing your educational trajectory.',
      'Good alignment with international scholarship objectives.',
    ],
    suggestions: [
      institutionMismatch.detected ? `Correct all mentions of ${institutionMismatch.detected_in_text} to ${institutionMismatch.selected_target} immediately.` : 'Name 1-2 specific research faculty members at your host institution and how your thesis connects to their recent publications.',
      'Quantify your undergraduate impact with numbers, metrics, or tangible project outputs.',
      'Clarify your 5-year post-graduation career roadmap in your home nation.',
    ],
    inline_comments: inlineComments,
  };
}

export async function POST(req: Request) {
  try {
    const { sopContent, scholarshipName, studentProfile } = await req.json();

    if (!sopContent || typeof sopContent !== 'string') {
      return NextResponse.json({ error: 'Please provide Statement of Purpose text to review.' }, { status: 400 });
    }

    const systemPrompt = `You are the Selection Committee Chair and Senior Admissions Evaluator for ${scholarshipName || 'Prestigious International Scholarship'}.
You are conducting a rigorous, exhaustive, committee-grade audit of an applicant's Statement of Purpose / Motivation Letter.
Candidate Profile: ${JSON.stringify(studentProfile || {})}

Target Program Selected: "${scholarshipName || 'General Application'}"

CRITICAL RULE 0 - TARGET INSTITUTION & SCHOLARSHIP AUDIT:
Thoroughly inspect the applicant's text for any mention of destination universities, degree programs, or scholarships (e.g., "University of Verona", "Sapienza", "Politecnico di Milano", "Politecnico di Torino", "University of Bologna", "DAAD", etc.).
- If the applicant's text explicitly addresses a DIFFERENT institution or scholarship than the selected target (e.g. selected target is "${scholarshipName}" but the text addresses "University of Verona", or vice-versa):
  1. Set "institution_mismatch": {
       "detected": true,
       "selected_target": "${scholarshipName}",
       "detected_in_text": "The exact name found in text (e.g. University of Verona)",
       "warning": "CRITICAL TARGET MISMATCH: You selected ${scholarshipName}, but your Statement of Purpose explicitly addresses [detected_in_text]. Submitting an application addressed to another institution is a fatal mistake leading to immediate committee disqualification."
     }
  2. Include an inline_comment with severity "critical" on the sentence naming the mismatched institution.
  3. Cap "academicAlignment" at 30, cap overall score below 60, and set "verdict": "Probable Board Rejection".
- If the text matches the selected target, or if the selected target is general/unspecified:
  Set "institution_mismatch": {
    "detected": false,
    "selected_target": "${scholarshipName}",
    "detected_in_text": "Institution name found in text",
    "warning": null
  }

Scoring Rubric (0 - 100 Scale):
- 85 to 100: Likely Interview / Finalist. Compelling narrative, flawless institutional depth (names labs/faculty), concrete metrics, airtight home-country impact plan.
- 68 to 84: Competitive Pool (Borderline). Solid applicant, but lacks specific faculty alignment, relies on generic claims, or has mild committee fatigue cliches.
- Below 68: Probable Board Rejection. Vague, overly emotional, lacks academic rigor, reads like generic ChatGPT prose, or omits return-to-home-country plan.

Evaluation Dimensions (0-100 each):
- academicAlignment: Specificity regarding target curriculum, faculty research, and undergraduate coursework synergy.
- narrativeOriginality: Freedom from generic AI tropes and authentic voice.
- homeCountryImpact: Concrete knowledge transfer roadmap to their home country.
- structuralClarity: Flow, evidence-based claims, and persuasive rhetoric.

Rules:
1. "cliches_detected": Scan for formulaic AI tropes (e.g., "From a young age", "In today's fast-paced world", "A beacon of hope", "My passion knows no bounds"). If found, list exact phrase, why it causes committee fatigue, and a high-yield substitution.
2. "committee_concerns": List 2-3 blunt, honest skepticism points the selection board will debate when deciding whether to reject this file.
3. "inline_comments": Extract 2-4 exact quotes from the text, tag severity ("strength" | "suggestion" | "critical"), and provide a 3-tier progressive hint ladder for pedagogical scaffolding:
   - "comment": Diagnostic explanation of why the committee evaluates this part as weak or strong.
   - "hint_ladder": {
       "level1_socratic": "A probing self-reflection question prompting the student to think deeply and identify specific coursework, metrics, or experiences on their own without giving the answer away.",
       "level2_starter": "A structural sentence starter or framing template (e.g. 'During my capstone project at [University], I applied [Method] to [Problem], which...') to scaffold their writing while preserving their authentic voice.",
       "level3_model": "A fully polished, committee-grade model revision."
     }
   - "suggested_revision": Same text as hint_ladder.level3_model (for backward compatibility).

Respond strictly with valid JSON:
{
  "score": number,
  "verdict": "Likely Interview / Finalist" | "Competitive Pool (Borderline)" | "Probable Board Rejection",
  "institution_mismatch": {
    "detected": boolean,
    "selected_target": string,
    "detected_in_text": string,
    "warning": string | null
  },
  "rubrics": {
    "academicAlignment": number,
    "narrativeOriginality": number,
    "homeCountryImpact": number,
    "structuralClarity": number
  },
  "feedback": "2-3 sentences of overall executive board summary",
  "committee_concerns": ["string", "string"],
  "cliches_detected": [
    {
      "phrase": "exact phrase from text",
      "reason": "why committee flags this",
      "recommended_fix": "better academic phrasing"
    }
  ],
  "strengths": ["string", "string", "string"],
  "suggestions": ["string", "string", "string"],
  "inline_comments": [
    {
      "quote": "exact sentence from text",
      "severity": "strength" | "suggestion" | "critical",
      "comment": "diagnostic feedback",
      "hint_ladder": {
        "level1_socratic": "probing self-reflection question",
        "level2_starter": "sentence starter / template",
        "level3_model": "complete model revision"
      },
      "suggested_revision": "concrete drop-in rewrite matching level3_model"
    }
  ]
}`;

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
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: `Statement of Purpose text:\n\n${sopContent}` },
            ],
            temperature: 0.25,
            max_tokens: 1800,
          }),
        });

        if (groqRes.ok) {
          const data = await groqRes.json();
          const rawJson = data.choices?.[0]?.message?.content;
          if (rawJson) {
            const parsed = JSON.parse(rawJson);
            if (typeof parsed.score === 'number') {
              const fallbackCheck = heuristicSopEvaluation(sopContent, scholarshipName || 'this scholarship');
              const institutionMismatch = (parsed.institution_mismatch && parsed.institution_mismatch.detected)
                ? parsed.institution_mismatch
                : fallbackCheck.institution_mismatch;

              const isMismatched = Boolean(institutionMismatch?.detected);
              const score = isMismatched
                ? Math.min(58, Math.max(35, Math.round(parsed.score)))
                : Math.min(100, Math.max(0, Math.round(parsed.score)));
              const verdict = isMismatched
                ? 'Probable Board Rejection'
                : (parsed.verdict || (score >= 85 ? 'Likely Interview / Finalist' : score >= 68 ? 'Competitive Pool (Borderline)' : 'Probable Board Rejection'));

              const inlineComments = (parsed.inline_comments || []).map((c: any) => ({
                quote: c.quote || '',
                severity: c.severity || 'suggestion',
                comment: c.comment || '',
                hint_ladder: {
                  level1_socratic: c.hint_ladder?.level1_socratic || `How could you provide concrete evidence or metric-based proof for: "${(c.quote || '').slice(0, 50)}..."?`,
                  level2_starter: c.hint_ladder?.level2_starter || `Framing template: "During my academic project in [Field/Subject], I addressed [Problem] by applying [Method], resulting in..."`,
                  level3_model: c.hint_ladder?.level3_model || c.suggested_revision || '',
                },
                suggested_revision: c.suggested_revision || c.hint_ladder?.level3_model || '',
              }));

              if (isMismatched && !inlineComments.some((c: any) => c.severity === 'critical')) {
                inlineComments.unshift({
                  quote: institutionMismatch.detected_in_text || 'Statement of Purpose',
                  severity: 'critical',
                  comment: `CRITICAL TARGET MISMATCH: Your draft explicitly names "${institutionMismatch.detected_in_text}", but your selected target is "${institutionMismatch.selected_target}". Selection committees immediately disqualify files addressed to another institution.`,
                  hint_ladder: {
                    level1_socratic: `Which institution are you actually applying to? How does referencing ${institutionMismatch.detected_in_text} appear to the admissions board of ${institutionMismatch.selected_target}?`,
                    level2_starter: `Align your target: "I am applying to the postgraduate program at ${institutionMismatch.selected_target} to..."`,
                    level3_model: `I am applying to the graduate program at ${institutionMismatch.selected_target} to advance my academic focus...`,
                  },
                  suggested_revision: `I am applying to the graduate program at ${institutionMismatch.selected_target} to advance my academic focus...`,
                });
              }

              return NextResponse.json({
                score,
                verdict,
                institution_mismatch: institutionMismatch,
                rubrics: {
                  academicAlignment: isMismatched ? Math.min(30, parsed.rubrics?.academicAlignment ?? 30) : (parsed.rubrics?.academicAlignment ?? score),
                  narrativeOriginality: parsed.rubrics?.narrativeOriginality ?? score,
                  homeCountryImpact: parsed.rubrics?.homeCountryImpact ?? score,
                  structuralClarity: parsed.rubrics?.structuralClarity ?? score,
                },
                feedback: isMismatched
                  ? `CRITICAL ALERT: Your draft explicitly addresses "${institutionMismatch.detected_in_text}", but you selected "${institutionMismatch.selected_target}". Selection committees immediately disqualify applications addressed to another institution. Please correct your target institution.`
                  : (parsed.feedback || 'Statement evaluated.'),
                committee_concerns: parsed.committee_concerns || [],
                cliches_detected: parsed.cliches_detected || [],
                strengths: parsed.strengths || [],
                suggestions: parsed.suggestions || [],
                inline_comments: inlineComments,
              });
            }
          }
        } else {
          console.error('Groq SOP Review API error:', groqRes.status, await groqRes.text());
        }
      } catch (apiErr) {
        console.error('Groq SOP Review API exception:', apiErr);
      }
    }

    // Heuristic fallback if AI service is temporarily unavailable
    return NextResponse.json(heuristicSopEvaluation(sopContent, scholarshipName || 'this scholarship'));
  } catch (err: any) {
    console.error('SOP review exception:', err);
    return NextResponse.json(
      { error: 'Failed to analyze Statement of Purpose. Please try again.' },
      { status: 500 }
    );
  }
}
