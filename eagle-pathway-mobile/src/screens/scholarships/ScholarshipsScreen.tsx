import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TextInput, TouchableOpacity,
  StyleSheet, FlatList, RefreshControl
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Colors, Typography, Spacing, Radius, CommonStyles } from '@/utils/theme';
import { EmptyState, ErrorState, ScaleBounce } from '@/components/common';
import { ListSkeleton } from '@/components/LoadingSkeleton';
import { useScholarshipStore } from '@/store/scholarshipStore';
import { Scholarship } from '@/types';
import { format } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';
import { getFlagEmoji } from '@eagle-pathway/shared';
import { daysUntil, deadlineLabel } from '@/utils/deadlines';

const DEGREE_FILTERS = ['All', 'Undergraduate', 'Masters', 'PhD', 'Fully Funded'];

function freshnessLabel(scholarship: Scholarship) {
  if (scholarship.source_status === 'verified' && scholarship.verified_at) {
    return `Verified ${format(new Date(scholarship.verified_at), 'MMM d')}`;
  }
  if (scholarship.source_status === 'stale') return 'Needs recheck';
  if (scholarship.source_status === 'broken') return 'Link issue';
  return 'Unverified';
}

function freshnessTone(sourceStatus?: Scholarship['source_status']) {
  if (sourceStatus === 'verified') return { bg: Colors.greenLight, color: Colors.green };
  if (sourceStatus === 'broken') return { bg: Colors.redLight, color: Colors.red };
  return { bg: Colors.goldLight, color: Colors.goldDark };
}

import { withTimeout } from '@/utils/asyncUtils';

export default function ScholarshipsScreen({ hideBack = false }: { hideBack?: boolean }) {
  const { scholarships, savedScholarshipIds, loadScholarships, toggleSaveScholarship, isLoadingScholarships } = useScholarshipStore();
  const [search, setSearch] = useState('');
  const [selectedFilters, setSelectedFilters] = useState<string[]>(['All']);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [showFilters, setShowFilters] = useState(true);
  const [error, setError] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try { 
      await withTimeout(loadScholarships(), 4000); 
      setIsOffline(false);
    } catch (e) { 
      console.warn('[ScholarshipsScreen] Network load failed, checking cached list:', e);
      try {
        await loadScholarships();
        if (useScholarshipStore.getState().scholarships.length > 0) {
          setIsOffline(true);
          return;
        }
      } catch {}
      setError(true); 
    }
  }, [loadScholarships]);

  useEffect(() => { load(); }, []);

  const toggleFilter = (filter: string) => {
    if (filter === 'All') {
      setSelectedFilters(['All']);
      return;
    }
    setSelectedFilters(prev => {
      const withoutAll = prev.filter(f => f !== 'All');
      const exists = withoutAll.includes(filter);
      const next = exists ? withoutAll.filter(f => f !== filter) : [...withoutAll, filter];
      return next.length === 0 ? ['All'] : next;
    });
  };

  const filtered = (scholarships || [])
    .filter(s => {
      const matchSearch = !search || (s.name || '').toLowerCase().includes(search.toLowerCase()) || (s.country || '').toLowerCase().includes(search.toLowerCase());
      
      if (showSavedOnly && !savedScholarshipIds.includes(s.id)) {
        return false;
      }

      if (selectedFilters.includes('All') || selectedFilters.length === 0) {
        return matchSearch;
      }

      const degreeFilters = selectedFilters.filter(f => f !== 'Fully Funded');
      const hasFullyFundedFilter = selectedFilters.includes('Fully Funded');

      const matchDegree = degreeFilters.length === 0 || (s.degree_levels && s.degree_levels.some(d => degreeFilters.some(df => df.toLowerCase() === d.toLowerCase())));
      const matchFunding = !hasFullyFundedFilter || s.funding_type === 'fully_funded';

      return matchSearch && matchDegree && matchFunding;
    })
    .sort((a, b) => {
      const aDays = a.deadline ? daysUntil(a.deadline) : NaN;
      const bDays = b.deadline ? daysUntil(b.deadline) : NaN;
      const aClosed = (a as any).application_status === 'closed' || (!Number.isNaN(aDays) && aDays < 0);
      const bClosed = (b as any).application_status === 'closed' || (!Number.isNaN(bDays) && bDays < 0);

      if (aClosed !== bClosed) {
        return aClosed ? 1 : -1; // Open scholarships first, closed scholarships below
      }

      const aTime = a.deadline ? new Date(a.deadline).getTime() : NaN;
      const bTime = b.deadline ? new Date(b.deadline).getTime() : NaN;

      if (!aClosed) {
        if (!isNaN(aTime) && !isNaN(bTime)) return aTime - bTime;
        if (!isNaN(aTime)) return -1;
        if (!isNaN(bTime)) return 1;
        return (a.name || '').localeCompare(b.name || '');
      } else {
        if (!isNaN(aTime) && !isNaN(bTime)) return bTime - aTime;
        if (!isNaN(aTime)) return -1;
        if (!isNaN(bTime)) return 1;
        return (a.name || '').localeCompare(b.name || '');
      }
    });

  return (
    <SafeAreaView style={CommonStyles.screenBg} edges={hideBack ? ['bottom'] : ['top', 'bottom']}>
      <View style={styles.hero}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: hideBack ? 'flex-end' : 'space-between', marginBottom: Spacing.sm }}>
          {!hideBack && (
            <TouchableOpacity 
              style={{ width: 36, height: 36, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 10, alignItems: 'center', justifyContent: 'center' }} 
              onPress={() => {
                if (showSavedOnly) {
                  setShowSavedOnly(false);
                } else if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace('/(tabs)/home');
                }
              }}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={Colors.white} />
            </TouchableOpacity>
          )}

          <TouchableOpacity 
            style={[
              styles.filterIconBtn, 
              showSavedOnly && { backgroundColor: Colors.gold, borderColor: Colors.gold },
              { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 34 }
            ]} 
            onPress={() => setShowSavedOnly(!showSavedOnly)}
            activeOpacity={0.8}
          >
            <Ionicons name={showSavedOnly ? "bookmark" : "bookmark-outline"} size={16} color={Colors.white} />
            <Text style={{ fontSize: 13, fontWeight: Typography.bold, color: Colors.white }}>
              {savedScholarshipIds.length}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.heroTop}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {showSavedOnly && <Ionicons name="bookmark" size={24} color={Colors.gold} />}
            <View>
              <Text style={styles.heroTitle}>{showSavedOnly ? 'Saved Scholarships' : 'Scholarships'}</Text>
              <Text style={styles.heroSub}>{filtered.length} opportunities available</Text>
            </View>
          </View>
          <TouchableOpacity
            style={[styles.filterIconBtn, showFilters && { backgroundColor: 'rgba(255,255,255,0.24)', borderColor: 'rgba(255,255,255,0.4)' }]}
            onPress={() => setShowFilters(prev => !prev)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Toggle degree filters"
          >
            <Ionicons name="options-outline" size={18} color={Colors.white} />
          </TouchableOpacity>
        </View>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color="rgba(255,255,255,0.5)" />
          <TextInput
            style={styles.searchInput}
            placeholder="Country, university, field..."
            value={search}
            onChangeText={setSearch}
            placeholderTextColor="rgba(255,255,255,0.5)"
          />
        </View>
        {showFilters && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: Spacing.md }} contentContainerStyle={{ gap: Spacing.sm }}>
            {DEGREE_FILTERS.map(f => {
              const isActive = selectedFilters.includes(f);
              return (
                <TouchableOpacity
                  key={f}
                  style={[styles.filterChip, isActive && styles.filterChipActive]}
                  onPress={() => toggleFilter(f)}
                  activeOpacity={0.8}
                >
                  {isActive && f !== 'All' && (
                    <Ionicons name="checkmark" size={12} color={Colors.white} style={{ marginRight: 4 }} />
                  )}
                  <Text style={[styles.filterChipText, isActive && styles.filterChipTextActive]}>
                    {f}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>

      {isLoadingScholarships ? (
        <View style={{ flex: 1, paddingTop: Spacing.lg, paddingHorizontal: Spacing.xl }}>
          <ListSkeleton count={4} />
        </View>
      ) : error && (scholarships || []).length === 0 ? (
        <ErrorState subtitle="We couldn't load scholarships. Check your connection and retry." onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState 
          icon="school-outline" 
          title="No scholarships found" 
          subtitle="Try adjusting your search or filters"
          actionLabel="Clear Filters"
          onAction={() => { setSearch(''); setSelectedFilters(['All']); }}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={s => s.id}
          ListHeaderComponent={
            <>
              {isOffline && (
                <View style={styles.offlineBanner}>
                  <Ionicons name="cloud-offline-outline" size={15} color="#D97706" />
                  <Text style={styles.offlineBannerText}>Showing offline saved scholarships • Pull down to retry</Text>
                </View>
              )}
              <TouchableOpacity
                style={styles.communityBanner}
                onPress={() => router.push('/scholarship/submit')}
                activeOpacity={0.85}
              >
                <View style={styles.communityBannerLeft}>
                  <View style={styles.communityIconWrap}>
                    <Ionicons name="sparkles" size={18} color={Colors.gold} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.communityBannerTitle}>Know a scholarship we missed?</Text>
                    <Text style={styles.communityBannerSub}>Suggest it to our team to help fellow students worldwide.</Text>
                  </View>
                </View>
                <View style={styles.communityBannerBtn}>
                  <Text style={styles.communityBannerBtnText}>Suggest +</Text>
                </View>
              </TouchableOpacity>
            </>
          }
          renderItem={({ item }) => (
            <ScholarshipCard
              scholarship={item}
              isSaved={savedScholarshipIds.includes(item.id)}
              onSave={() => toggleSaveScholarship(item.id)}
            />
          )}
          contentContainerStyle={{ paddingTop: Spacing.md, paddingBottom: 100 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isLoadingScholarships} onRefresh={load} tintColor={Colors.blue} />}
          initialNumToRender={8} maxToRenderPerBatch={8} windowSize={5} removeClippedSubviews={true}
        />
      )}
    </SafeAreaView>
  );
}

export function ScholarshipCard({ scholarship: s, isSaved, onSave }: { scholarship: Scholarship; isSaved: boolean; onSave: () => void }) {
  const freshness = freshnessTone(s.source_status);
  const daysLeft = s.deadline ? daysUntil(s.deadline) : NaN;
  const isUrgent = !Number.isNaN(daysLeft) && daysLeft >= 0 && daysLeft <= 14;
  const isClosed = (s as any).application_status === 'closed' || (!Number.isNaN(daysLeft) && daysLeft < 0);

  return (
    <ScaleBounce
      style={styles.card}
      onPress={() => router.push({ pathname: '/scholarship-detail', params: { scholarshipId: s.id } })}
    >
      {s.image_url && (
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: s.image_url }}
            style={styles.cardImage}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={200}
          />
          <View style={styles.imageOverlay} />
          <View style={styles.imageBadge}>
            <Text style={styles.imageBadgeText}>{s.funding_type === 'fully_funded' ? 'Full Funding' : 'Partial'}</Text>
          </View>
        </View>
      )}
      
      <View style={styles.cardContent}>
        <View style={styles.cardTop}>
          <View style={styles.flagAndTitle}>
            <View style={[styles.flagCircle, { padding: 4 }]}>
              {(() => {
                const flag = getFlagEmoji(s.country_flag);
                const isWord = /[a-zA-Z]/.test(flag);
                return (
                  <Text 
                    numberOfLines={1} 
                    adjustsFontSizeToFit 
                    minimumFontScale={0.5} 
                    style={{ 
                      fontSize: isWord ? 9 : 22, 
                      fontWeight: isWord ? 'bold' : 'normal', 
                      textAlign: 'center', 
                      color: Colors.text 
                    }}
                  >
                    {flag}
                  </Text>
                );
              })()}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.schName} numberOfLines={2}>{s.name}</Text>
              <Text style={styles.schOrg} numberOfLines={1}>{s.organization}</Text>
            </View>
          </View>
          <TouchableOpacity onPress={onSave} style={styles.saveBtn} activeOpacity={0.7}>
            <Ionicons name={isSaved ? "bookmark" : "bookmark-outline"} size={20} color={isSaved ? Colors.blue : Colors.textSecondary} />
          </TouchableOpacity>
        </View>
 
        <View style={styles.cardFooter}>
          <View style={styles.metaRow}>
            {s.deadline && (
              <View style={[styles.metaPill, { backgroundColor: isClosed ? '#F1F5F9' : isUrgent ? Colors.redLight : '#FEF3C7' }]}>
                <Ionicons name={isClosed ? "close-circle-outline" : isUrgent ? "flame" : "time-outline"} size={12} color={isClosed ? '#64748B' : isUrgent ? Colors.red : '#D97706'} style={{ marginRight: 4 }} />
                <Text style={[styles.metaText, { color: isClosed ? '#64748B' : isUrgent ? Colors.red : '#D97706', fontWeight: 'bold' }]}>
                  {!Number.isNaN(daysLeft) ? deadlineLabel(daysLeft) : format(new Date(s.deadline), 'MMM d')}
                </Text>
              </View>
            )}
            <View style={[styles.metaPill, { backgroundColor: Colors.blueLight }]}>
               <Ionicons name="location-outline" size={12} color={Colors.blue} style={{ marginRight: 4 }} />
               <Text style={[styles.metaText, { color: Colors.blue }]}>{s.country || 'International'}</Text>
            </View>
            <View style={[styles.metaPill, { backgroundColor: freshness.bg }]}>
              <Ionicons name="shield-checkmark-outline" size={12} color={freshness.color} style={{ marginRight: 4 }} />
              <Text style={[styles.metaText, { color: freshness.color }]}>{freshnessLabel(s)}</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.border} />
        </View>
      </View>
    </ScaleBounce>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: Colors.blueDark, padding: Spacing.xl, paddingBottom: Spacing['2xl'] },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: Spacing.md },
  heroTitle: { fontSize: Typography['5xl'], fontWeight: Typography.bold, color: Colors.white },
  heroSub: { fontSize: Typography.base, color: 'rgba(255,255,255,0.65)', marginTop: 2 },
  filterIconBtn: { width: 36, height: 36, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  searchBar: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: Radius.lg, flexDirection: 'row', alignItems: 'center', padding: Spacing.md, gap: Spacing.sm, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  searchInput: { flex: 1, fontSize: Typography.md, color: Colors.white },
  filterChip: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.2)', borderRadius: Radius.full, paddingHorizontal: Spacing.md, paddingVertical: 5, backgroundColor: 'transparent' },
  filterChipActive: { borderColor: 'rgba(255,255,255,0.5)', backgroundColor: 'rgba(255,255,255,0.15)' },
  filterChipText: { fontSize: Typography.sm, fontWeight: Typography.semibold, color: 'rgba(255,255,255,0.7)' },
  filterChipTextActive: { color: Colors.white },
  card: { 
    marginHorizontal: Spacing.xl, 
    marginBottom: Spacing.lg, 
    backgroundColor: Colors.card, 
    borderRadius: Radius['2xl'], 
    borderWidth: 1, 
    borderColor: Colors.border, 
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  imageContainer: { width: '100%', height: 120, position: 'relative' },
  cardImage: { width: '100%', height: '100%' },
  imageOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.1)' },
  imageBadge: { position: 'absolute', top: 12, right: 12, backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  imageBadgeText: { color: Colors.white, fontSize: 10, fontWeight: 'bold' },
  cardContent: { padding: Spacing.lg },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: Spacing.lg },
  flagAndTitle: { flexDirection: 'row', gap: Spacing.md, flex: 1, alignItems: 'center' },
  flagCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.bg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  schName: { fontSize: Typography.md, fontWeight: Typography.bold, color: Colors.text, marginBottom: 2 },
  schOrg: { fontSize: Typography.xs, color: Colors.textSecondary, fontWeight: '500' },
  saveBtn: { width: 36, height: 36, backgroundColor: Colors.bg, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: Spacing.md, borderTopWidth: 1, borderTopColor: '#f1f5f9' },
  metaRow: { flexDirection: 'row', gap: Spacing.sm, flexWrap: 'wrap', flex: 1 },
  metaPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  metaText: { fontSize: 11, fontWeight: 'bold' },
  communityBanner: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.md,
    backgroundColor: '#EFF6FF',
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  communityBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  communityIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: Colors.blueDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  communityBannerTitle: {
    fontSize: 13,
    fontWeight: Typography.bold,
    color: Colors.blueDark,
  },
  communityBannerSub: {
    fontSize: 11,
    color: '#1E40AF',
    marginTop: 1,
    lineHeight: 14,
  },
  communityBannerBtn: {
    backgroundColor: Colors.blueDark,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  communityBannerBtnText: {
    fontSize: 12,
    fontWeight: Typography.bold,
    color: Colors.white,
  },
  offlineBanner: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.md,
    backgroundColor: '#FFFBEB',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  offlineBannerText: {
    fontSize: 12,
    fontWeight: Typography.medium,
    color: '#B45309',
  },
});
