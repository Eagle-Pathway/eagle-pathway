import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet,
  TextInput, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { Ionicons } from '@expo/vector-icons';
import { scholarshipsService } from '@/services/scholarships';
import { interviewService, type AnswerFeedback } from '@/services/interview';
import { useAuthStore } from '@/store/authStore';
import type { Scholarship } from '@/types';

type Phase = 'intro' | 'interview' | 'done';

export function MockInterviewScreen() {
  const { scholarshipId } = useLocalSearchParams<{ scholarshipId?: string }>();
  const { user } = useAuthStore();
  const [scholarship, setScholarship] = useState<Scholarship | null>(null);

  const [phase, setPhase] = useState<Phase>('intro');
  const [questions, setQuestions] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(false);
  const [loadingFeedback, setLoadingFeedback] = useState(false);

  useEffect(() => {
    if (scholarshipId) scholarshipsService.getScholarshipById(scholarshipId).then(setScholarship).catch(() => {});
  }, [scholarshipId]);

  const start = async () => {
    setLoadingQuestions(true);
    try {
      const qs = await interviewService.getQuestions(scholarship, user, 5);
      setQuestions(qs);
      setIndex(0);
      setScores([]);
      setAnswer('');
      setFeedback(null);
      setPhase('interview');
    } finally {
      setLoadingQuestions(false);
    }
  };

  const getFeedback = async () => {
    if (!answer.trim()) return;
    setLoadingFeedback(true);
    try {
      const fb = await interviewService.getFeedback({
        question: questions[index],
        answer,
        scholarship,
        student: user,
      });
      setFeedback(fb);
      setScores(prev => [...prev, fb.score]);
    } finally {
      setLoadingFeedback(false);
    }
  };

  const next = () => {
    setFeedback(null);
    setAnswer('');
    if (index + 1 >= questions.length) setPhase('done');
    else setIndex(index + 1);
  };

  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="arrow-back" size={20} color={Colors.text} />
        </TouchableOpacity>
        <Text style={s.title} numberOfLines={1}>Mock Interview</Text>
        <View style={{ width: 44 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={{ padding: Spacing.xl, paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
          {phase === 'intro' && (
            <View>
              <View style={s.introIconCircle}>
                <Ionicons name="mic" size={38} color={Colors.blue} />
              </View>
              <Text style={s.h1}>Practice your interview</Text>
              <Text style={[s.body, { textAlign: 'center' }]}>
                {scholarship ? `Get ready for your ${scholarship.name} interview. ` : ''}
                Answer realistic panel questions in your own words and receive instant STAR coaching and follow-up probes.
              </Text>

              <View style={s.introCard}>
                <Text style={s.introCardTitle}>Session Overview</Text>
                <View style={s.introRow}>
                  <View style={s.introRowIcon}>
                    <Ionicons name="chatbubbles-outline" size={18} color={Colors.blue} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.introRowLabel}>5 Tailored Questions</Text>
                    <Text style={s.introRowSub}>Calibrated to your profile and target scholarship</Text>
                  </View>
                </View>
                <View style={s.introRow}>
                  <View style={s.introRowIcon}>
                    <Ionicons name="sparkles-outline" size={18} color={Colors.blue} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.introRowLabel}>STAR Method Coaching</Text>
                    <Text style={s.introRowSub}>Situation, Task, Action, Result feedback after every answer</Text>
                  </View>
                </View>
                <View style={[s.introRow, { marginBottom: 0 }]}>
                  <View style={s.introRowIcon}>
                    <Ionicons name="time-outline" size={18} color={Colors.blue} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.introRowLabel}>~5-8 Minutes</Text>
                    <Text style={s.introRowSub}>Practice at your own pace with adaptive follow-ups</Text>
                  </View>
                </View>
              </View>

              <TouchableOpacity style={s.primaryBtn} onPress={start} disabled={loadingQuestions} activeOpacity={0.85}>
                {loadingQuestions ? <ActivityIndicator color={Colors.white} /> : <Text style={s.primaryBtnText}>Start practice</Text>}
              </TouchableOpacity>
            </View>
          )}

          {phase === 'interview' && (
            <View>
              <Text style={s.progress}>Question {index + 1} of {questions.length}</Text>
              <View style={s.questionCard}>
                <Text style={s.questionText}>{questions[index]}</Text>
              </View>

              <TextInput
                style={s.answerInput}
                placeholder="Type your answer…"
                value={answer}
                onChangeText={setAnswer}
                multiline
                editable={!feedback}
                placeholderTextColor={Colors.textSecondary}
              />

              {!feedback ? (
                <TouchableOpacity style={[s.primaryBtn, (!answer.trim() || loadingFeedback) && { opacity: 0.6 }]} onPress={getFeedback} disabled={!answer.trim() || loadingFeedback} activeOpacity={0.85}>
                  {loadingFeedback ? <ActivityIndicator color={Colors.white} /> : <Text style={s.primaryBtnText}>Get feedback</Text>}
                </TouchableOpacity>
              ) : (
                <View>
                  <View style={s.feedbackCard}>
                    <View style={s.scoreRow}>
                      <View>
                        <Text style={s.scoreLabel}>Answer score</Text>
                        {feedback.difficultyLevel && (
                          <View style={[
                            s.diffBadge,
                            feedback.difficultyLevel === 'advanced' ? s.diffAdvanced :
                            feedback.difficultyLevel === 'foundational' ? s.diffFoundational : s.diffStandard
                          ]}>
                            <Text style={s.diffBadgeText}>
                              {feedback.difficultyLevel === 'advanced' ? 'Advanced Depth Probe' :
                               feedback.difficultyLevel === 'foundational' ? 'Scaffolded Bridging' : 'Calibrated Pacing'}
                            </Text>
                          </View>
                        )}
                      </View>
                      <Text style={[s.scoreValue, { color: feedback.score >= 75 ? Colors.green : feedback.score >= 55 ? Colors.goldDark : Colors.red }]}>{feedback.score}/100</Text>
                    </View>
                    <Text style={s.feedbackText}>{feedback.feedback}</Text>

                    {feedback.starGuidance && (
                      <View style={s.starCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                          <Ionicons name="sparkles" size={14} color={Colors.blue} />
                          <Text style={s.starTitle}>STAR Strategy Coaching</Text>
                        </View>
                        <Text style={s.starText}>{feedback.starGuidance}</Text>
                      </View>
                    )}

                    {feedback.followUpQuestion && (
                      <View style={s.followUpCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                          <Ionicons name="compass-outline" size={15} color={Colors.blueDark} />
                          <Text style={s.followUpTitle}>Adaptive Follow-Up Probe</Text>
                        </View>
                        <Text style={s.followUpText}>"{feedback.followUpQuestion}"</Text>
                      </View>
                    )}

                    {feedback.tips.map((tip, i) => (
                      <View key={i} style={s.tipRow}>
                        <Ionicons name="bulb-outline" size={16} color={Colors.gold} />
                        <Text style={s.tipText}>{tip}</Text>
                      </View>
                    ))}
                  </View>
                  <TouchableOpacity style={s.primaryBtn} onPress={next} activeOpacity={0.85}>
                    <Text style={s.primaryBtnText}>{index + 1 >= questions.length ? 'See summary' : 'Next question'}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          {phase === 'done' && (
            <View style={{ alignItems: 'center' }}>
              <View style={{ alignItems: 'center', marginBottom: Spacing.md }}>
                <Ionicons name="trophy" size={48} color={Colors.gold} />
              </View>
              <Text style={s.h1}>Practice complete</Text>
              <View style={s.summaryScore}>
                <Text style={[s.summaryNum, { color: avg >= 75 ? Colors.green : avg >= 55 ? Colors.goldDark : Colors.red }]}>{avg}</Text>
                <Text style={s.summaryLbl}>average / 100 across {scores.length} answers</Text>
              </View>
              <Text style={[s.body, { textAlign: 'center' }]}>
                Keep practicing — strong interview answers are specific, structured, and tied to the scholarship's mission.
              </Text>

              {/* Human-in-the-Loop Tutor Escalation Bridge */}
              <View style={s.tutorBridgeCard}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Ionicons name="school" size={20} color={Colors.blue} />
                  <Text style={s.tutorBridgeTitle}>1-on-1 Mock Interview Mentorship</Text>
                </View>
                <Text style={s.tutorBridgeSub}>
                  Rehearse live with a verified international scholarship winner who has navigated authentic selection panels.
                </Text>
                <TouchableOpacity
                  style={s.tutorBridgeBtn}
                  onPress={() => router.push('/(tabs)/tutors')}
                  activeOpacity={0.85}
                >
                  <Text style={s.tutorBridgeBtnText}>Book 1-on-1 Interview Session</Text>
                  <Ionicons name="arrow-forward" size={14} color={Colors.white} />
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={s.primaryBtn} onPress={start} activeOpacity={0.85}>
                <Text style={s.primaryBtnText}>Practice again</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.secondaryBtn} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))} activeOpacity={0.85}>
                <Text style={s.secondaryBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.xl, backgroundColor: Colors.white, borderBottomWidth: 1, borderBottomColor: Colors.border },
  backBtn: { width: 44, height: 44, backgroundColor: Colors.grayLight, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: Typography.xl, fontWeight: Typography.bold, color: Colors.text, flex: 1 },
  introIconCircle: { width: 76, height: 76, borderRadius: 38, backgroundColor: Colors.blueLight, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: Spacing.md },
  introCard: { backgroundColor: Colors.card, borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.xl },
  introCardTitle: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: Spacing.md },
  introRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.md, marginBottom: Spacing.md },
  introRowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: Colors.blueLight, alignItems: 'center', justifyContent: 'center' },
  introRowLabel: { fontSize: Typography.md, fontWeight: Typography.semibold, color: Colors.text },
  introRowSub: { fontSize: Typography.xs, color: Colors.textSecondary, marginTop: 2, lineHeight: 16 },
  h1: { fontSize: Typography['2xl'], fontWeight: Typography.bold, color: Colors.text, textAlign: 'center', marginBottom: Spacing.sm },
  body: { fontSize: Typography.md, color: Colors.textSecondary, lineHeight: 22, marginBottom: Spacing.xl },
  progress: { fontSize: Typography.sm, fontWeight: Typography.bold, color: Colors.blue, marginBottom: Spacing.sm },
  questionCard: { backgroundColor: Colors.blueDark, borderRadius: Radius.xl, padding: Spacing.lg, marginBottom: Spacing.lg },
  questionText: { fontSize: Typography.lg, fontWeight: Typography.semibold, color: Colors.white, lineHeight: 26 },
  answerInput: { backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.lg, padding: Spacing.md, minHeight: 120, fontSize: Typography.md, textAlignVertical: 'top', marginBottom: Spacing.lg, color: Colors.text },
  primaryBtn: { backgroundColor: Colors.blue, borderRadius: Radius.lg, padding: 16, alignItems: 'center' },
  primaryBtnText: { color: Colors.white, fontSize: Typography.md, fontWeight: Typography.bold },
  secondaryBtn: { padding: 14, alignItems: 'center', marginTop: Spacing.sm },
  secondaryBtnText: { color: Colors.textSecondary, fontSize: Typography.md, fontWeight: Typography.semibold },
  feedbackCard: { backgroundColor: Colors.card, borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: Colors.border, marginBottom: Spacing.lg },
  scoreRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.sm },
  scoreLabel: { fontSize: Typography.sm, color: Colors.textSecondary, fontWeight: Typography.semibold, textTransform: 'uppercase', letterSpacing: 0.5 },
  scoreValue: { fontSize: Typography['2xl'], fontWeight: Typography.bold },
  feedbackText: { fontSize: Typography.md, color: Colors.text, lineHeight: 22, marginBottom: Spacing.md },
  tipRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.sm, alignItems: 'flex-start' },
  tipText: { flex: 1, fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20 },
  summaryScore: { alignItems: 'center', marginBottom: Spacing.xl },
  summaryNum: { fontSize: 56, fontWeight: Typography.bold },
  summaryLbl: { fontSize: Typography.sm, color: Colors.textSecondary },
  diffBadge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full, marginTop: 4 },
  diffAdvanced: { backgroundColor: '#EDE9FE' },
  diffFoundational: { backgroundColor: '#FEF3C7' },
  diffStandard: { backgroundColor: '#E0E7FF' },
  diffBadgeText: { fontSize: 10, fontWeight: Typography.bold, color: Colors.blueDark, textTransform: 'uppercase' },
  starCard: { backgroundColor: '#EFF6FF', borderRadius: Radius.md, padding: Spacing.sm, marginBottom: Spacing.md, borderWidth: 1, borderColor: '#BFDBFE' },
  starTitle: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.blue, textTransform: 'uppercase' },
  starText: { fontSize: Typography.sm, color: Colors.text, lineHeight: 18 },
  followUpCard: { backgroundColor: '#F8FAFC', borderRadius: Radius.md, padding: Spacing.sm, marginBottom: Spacing.md, borderWidth: 1, borderColor: Colors.border },
  followUpTitle: { fontSize: Typography.xs, fontWeight: Typography.bold, color: Colors.blueDark, textTransform: 'uppercase' },
  followUpText: { fontSize: Typography.sm, color: Colors.text, fontStyle: 'italic', lineHeight: 18 },
  tutorBridgeCard: { width: '100%', backgroundColor: '#EFF6FF', borderRadius: Radius.xl, padding: Spacing.lg, borderWidth: 1, borderColor: '#BFDBFE', marginBottom: Spacing.xl, alignItems: 'flex-start' },
  tutorBridgeTitle: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.blueDark },
  tutorBridgeSub: { fontSize: Typography.sm, color: Colors.textSecondary, lineHeight: 20, marginBottom: Spacing.md },
  tutorBridgeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: Colors.blue, paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, borderRadius: Radius.lg },
  tutorBridgeBtnText: { color: Colors.white, fontSize: Typography.sm, fontWeight: Typography.bold },
});
