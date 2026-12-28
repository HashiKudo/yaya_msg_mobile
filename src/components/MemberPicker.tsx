import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { PerfFlatList } from './PerfFlatList';
import { CenterSpinner } from './Loaders';
import { NetworkImage } from './NetworkImage';
import { ScalePressable } from './Motion';
import { FilterChips } from './FilterChips';
import { useMemberStore } from '../store';
import { Member } from '../types';
import {
  normalizeMember,
  memberSearchText,
  isRoomMember,
  resolveTeamBadgeColors,
} from '../utils/members';
import { normalizeUrl } from '../utils/data';
import { useI18n } from '../i18n';
import { usePalette, radii, spacing } from '../theme';
import { typography } from '../theme/typography';
import { Pill } from './Pill';
import { SearchBar } from './SearchBar';

export interface MemberQuickItem {
  member: Member;
  subtitle?: string;
  accentSubtitle?: boolean;
}

export interface MemberQuickSection {
  key: string;
  title: string;
  loading?: boolean;
  loadingText?: string;
  items: MemberQuickItem[];
}

interface MemberPickerProps {
  selectedMember: Member | null;
  onSelect: (_member: Member) => void;
  placeholder?: string;
  limit?: number;
  activeOnly?: boolean;

  compact?: boolean;

  quickMembers?: Member[];

  quickSections?: MemberQuickSection[];

  showTeams?: boolean;

  collapsible?: boolean;

  bleedInsets?: { left: number; right: number; sidePad?: number };
}

function memberShortName(member: Member): string {
  return member.ownerName.split('-').pop() || member.ownerName;
}

function memberTeamBadgeLabel(member: Member): string {
  const rawTeam = String(member.team || '').trim();
  if (rawTeam) {
    return rawTeam.replace(/^TEAM\s+/i, '').trim() || rawTeam;
  }
  return String(member.groupName || '').trim();
}

export default function MemberPicker({
  selectedMember,
  onSelect,
  placeholder = '搜索成员...',
  limit = 10,
  activeOnly = true,
  compact = false,
  quickMembers,
  quickSections,
  showTeams = false,
  collapsible = false,
  bleedInsets,
}: MemberPickerProps) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const isIos = Platform.OS === 'ios';
  const { t } = useI18n();
  const members = useMemberStore((state) => state.members);
  const membersLoaded = useMemberStore((state) => state.membersLoaded);
  const [query, setQuery] = useState('');
  const [selectedTeam, setSelectedTeam] = useState('全部');
  const [expanded, setExpanded] = useState(!selectedMember);
  const ph = placeholder === '搜索成员...' ? t('搜索成员...') : placeholder;

  useEffect(() => {
    if (!collapsible) return;
    if (!selectedMember) setExpanded(true);
  }, [collapsible, selectedMember]);

  const teamOptions = useMemo(() => {
    if (!showTeams) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const m of members) {
      if (activeOnly && !isRoomMember(m)) continue;
      const g = String(m.groupName || '').trim();
      if (!g || seen.has(g)) continue;
      seen.add(g);
      list.push(g);
    }
    const order = ['SNH48', 'GNZ48', 'BEJ48', 'CKG48', 'CGT48'];
    list.sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.localeCompare(b);
    });
    return ['全部', ...list];
  }, [members, showTeams, activeOnly]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hasTeamFilter = showTeams && selectedTeam !== '全部';
    if (!q && !hasTeamFilter) return [];
    const list = members.filter(
      (member) =>
        (!activeOnly || isRoomMember(member)) &&
        (!hasTeamFilter || String(member.groupName || '').trim() === selectedTeam) &&
        (!q || memberSearchText(member).includes(q)),
    );
    const maxItems = hasTeamFilter && !q ? Math.max(limit, 36) : limit;
    return list.slice(0, maxItems);
  }, [members, query, limit, activeOnly, showTeams, selectedTeam]);

  const resolvedSections = useMemo<MemberQuickSection[]>(() => {
    if (Array.isArray(quickSections)) {
      return quickSections.filter((s) => s.items.length > 0 || s.loading);
    }
    if (Array.isArray(quickMembers) && quickMembers.length > 0) {
      return [
        {
          key: 'frequent',
          title: t('常用成员'),
          items: quickMembers.map((member) => ({
            member,
            subtitle: member.groupName || undefined,
          })),
        },
      ];
    }
    return [];
  }, [quickMembers, quickSections, t]);

  const isFiltering = Boolean(query.trim()) || (showTeams && selectedTeam !== '全部');
  const showQuick = !isFiltering && resolvedSections.length > 0;
  const sidePad = compact ? 0 : spacing.md;
  const hasBleed = Boolean(bleedInsets);
  const bleedLeft = bleedInsets ? bleedInsets.left + (bleedInsets.sidePad ?? 16) : 0;
  const bleedRight = bleedInsets ? bleedInsets.right + (bleedInsets.sidePad ?? 16) : 0;
  const horizScrollStyle = hasBleed
    ? [styles.horizontalScroll, { marginLeft: -bleedLeft, marginRight: -bleedRight }]
    : [styles.horizontalScroll, sidePad === 0 && styles.flushHorizontalScroll];
  const horizScrollContent = hasBleed
    ? [styles.chipList, { paddingLeft: bleedLeft + 2, paddingRight: bleedRight + 2 }]
    : [styles.chipList, { paddingHorizontal: sidePad === 0 ? 16 : sidePad }];

  const renderMemberCardChip = (
    member: Member,
    subtitle?: string,
    accentSubtitle = false,
    keySuffix = '',
  ) => {
    const active = selectedMember?.id === member.id;
    const avatarUri = normalizeUrl(member.avatar || '');
    const subText = subtitle ?? member.groupName;
    const subColor = active ? palette.tint : accentSubtitle ? palette.tint : palette.labelTertiary;
    const chipContent = (
      <>
        {avatarUri ? (
          <NetworkImage
            source={{ uri: avatarUri }}
            style={[styles.chipAvatar, { backgroundColor: palette.fill3 }]}
            fallbackIcon="account"
            thumbnail={96}
          />
        ) : (
          <View
            style={[styles.chipAvatar, styles.avatarFallback, { backgroundColor: palette.fill3 }]}
          >
            <MaterialCommunityIcons name="account" size={14} color={palette.labelTertiary} />
          </View>
        )}
        <View style={styles.chipTextCol}>
          <Text
            style={[
              styles.chipName,
              {
                color: active ? palette.tint : palette.label,
              },
            ]}
            numberOfLines={1}
          >
            {memberShortName(member)}
          </Text>
          {subText ? (
            <Text style={[styles.chipTeam, { color: subColor }]} numberOfLines={1}>
              {subText}
            </Text>
          ) : null}
        </View>
      </>
    );
    return (
      <ScalePressable
        key={`${keySuffix}${member.id}`}
        pressedScale={0.96}
        activeOpacity={0.85}
        onPress={() => {
          Keyboard.dismiss();
          onSelect(normalizeMember(member));
          if (collapsible) setExpanded(false);
        }}
        style={[
          styles.memberCardChip,
          {
            backgroundColor: active ? palette.tintSoft : palette.fill2,
            borderColor: active ? palette.tint : palette.hairline,
          },
        ]}
      >
        {chipContent}
      </ScalePressable>
    );
  };

  if (collapsible && selectedMember && !expanded) {
    const avatarUri = normalizeUrl(selectedMember.avatar || '');
    const pickedInner = (
      <>
        {avatarUri ? (
          <NetworkImage
            source={{ uri: avatarUri }}
            style={[styles.pickedAvatar, { backgroundColor: palette.fill3 }]}
            fallbackIcon="account"
            thumbnail={120}
          />
        ) : (
          <View
            style={[
              styles.pickedAvatar,
              styles.avatarFallback,
              { backgroundColor: palette.fill3 },
            ]}
          >
            <MaterialCommunityIcons name="account" size={20} color={palette.labelTertiary} />
          </View>
        )}
        <View style={styles.pickedMeta}>
          <Text style={[styles.pickedName, { color: palette.label }]} numberOfLines={1}>
            {memberShortName(selectedMember)}
          </Text>
          {selectedMember.groupName || selectedMember.team ? (
            <Text style={[styles.pickedSub, { color: palette.labelSecondary }]} numberOfLines={1}>
              {[selectedMember.groupName, selectedMember.team].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
        </View>
        <Pill label={t('更换')} selected onPress={() => setExpanded(true)} />
      </>
    );
    return (
      <View style={[styles.wrap, sidePad === 0 && styles.wrapCompact]}>
        <View
          style={[
            styles.pickedCard,
            {
              backgroundColor: palette.surface,
              borderColor: palette.hairline,
            },
          ]}
        >
          {pickedInner}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, sidePad === 0 && styles.wrapCompact]}>
      <View style={[styles.searchRow, { paddingHorizontal: sidePad }]}>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={ph}
          style={styles.searchBar}
        />
        {collapsible && selectedMember ? (
          <Pill label={t('收起')} onPress={() => setExpanded(false)} />
        ) : null}
      </View>

      {showTeams && teamOptions.length > 1 ? (
        <FilterChips
          items={teamOptions.map((g) => ({ key: g, label: g === '全部' ? t('全部') : g }))}
          value={selectedTeam}
          onSelect={setSelectedTeam}
          style={[
            styles.teamBar,
            hasBleed
              ? { marginLeft: -bleedLeft, marginRight: -bleedRight }
              : sidePad === 0
                ? styles.flushHorizontalScroll
                : { marginHorizontal: sidePad },
          ]}
          contentContainerStyle={
            hasBleed
              ? { paddingLeft: bleedLeft + 2, paddingRight: bleedRight + 2 }
              : { paddingLeft: sidePad === 0 ? 4 : 2, paddingRight: sidePad === 0 ? 4 : 2 }
          }
        />
      ) : null}

      {!membersLoaded ? (
        <View style={styles.loading}>
          <CenterSpinner />
        </View>
      ) : null}

      {showQuick ? (
        <View style={styles.quickWrap}>
          {resolvedSections.map((section) => (
            <View key={section.key} style={styles.quickSection}>
              <View style={[styles.quickHead, { paddingHorizontal: sidePad }]}>
                <View style={styles.quickHeadTitleRow}>
                  <Text style={[styles.sectionHint, { color: palette.labelSecondary }]}>
                    {section.title}
                  </Text>
                  {section.items.length > 0 ? (
                    <View style={[styles.sectionCountBadge, { backgroundColor: palette.fill2 }]}>
                      <Text
                        style={[
                          styles.sectionCountBadgeText,
                          { color: palette.labelSecondary },
                        ]}
                      >
                        {section.items.length}
                      </Text>
                    </View>
                  ) : null}
                  {section.loading ? <ActivityIndicator size="small" color={palette.tint} /> : null}
                </View>
              </View>
              {section.items.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  style={horizScrollStyle}
                  contentContainerStyle={horizScrollContent}
                >
                  {section.items.map((item) =>
                    renderMemberCardChip(
                      item.member,
                      item.subtitle,
                      Boolean(item.accentSubtitle),
                      `${section.key}-`,
                    ),
                  )}
                </ScrollView>
              ) : section.loading && section.loadingText ? (
                <Text
                  style={[
                    styles.quickLoadingText,
                    { color: palette.labelTertiary, paddingHorizontal: sidePad },
                  ]}
                >
                  {section.loadingText}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : isFiltering && filtered.length > 0 ? (
        showTeams ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={horizScrollStyle}
            contentContainerStyle={horizScrollContent}
          >
            {filtered.map((item) => renderMemberCardChip(item, item.groupName || undefined))}
          </ScrollView>
        ) : (
          <PerfFlatList
            horizontal
            data={filtered}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            style={horizScrollStyle}
            contentContainerStyle={horizScrollContent}
            renderItem={({ item }) => {
              const active = selectedMember?.id === item.id;
              const teamLabel = memberTeamBadgeLabel(item);
              const teamColors = resolveTeamBadgeColors(item.teamColor || item.groupColor, isDark);
              const badgeNode = teamLabel ? (
                <View
                  style={[
                    styles.compactTeamBadge,
                    teamColors
                      ? {
                          backgroundColor: teamColors.bg,
                          borderColor: teamColors.border,
                        }
                      : {
                          backgroundColor: palette.tintSoft,
                          borderColor: palette.hairline,
                        },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.compactTeamBadgeText,
                      { color: teamColors ? teamColors.text : palette.tint },
                    ]}
                  >
                    {teamLabel}
                  </Text>
                </View>
              ) : null;
              const onPick = () => {
                Keyboard.dismiss();
                onSelect(normalizeMember(item));
                if (collapsible) setExpanded(false);
              };
              if (isIos) {
                return (
                  <ScalePressable
                    pressedScale={0.94}
                    onPress={onPick}
                    accessibilityRole="button"
                    accessibilityLabel={item.ownerName}
                    style={styles.compactGlassShadow}
                  >
                    <LiquidGlassView
                      variant="regular"
                      interactive
                      borderRadius={18}
                      tintColor={active ? palette.tintSoft : undefined}
                      style={styles.compactGlassPill}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.compactNameText,
                          { color: active ? palette.tint : palette.label },
                        ]}
                      >
                        {memberShortName(item)}
                      </Text>
                      {badgeNode}
                    </LiquidGlassView>
                  </ScalePressable>
                );
              }
              return (
                <ScalePressable
                  pressedScale={0.95}
                  onPress={onPick}
                  accessibilityRole="button"
                  accessibilityLabel={item.ownerName}
                  style={[
                    styles.compactAndroidPill,
                    {
                      backgroundColor: active ? palette.tintSoft : palette.fill2,
                      borderColor: active ? palette.tint : palette.hairline,
                    },
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.compactNameText,
                      { color: active ? palette.tint : palette.label },
                    ]}
                  >
                    {memberShortName(item)}
                  </Text>
                  {badgeNode}
                </ScalePressable>
              );
            }}
          />
        )
      ) : membersLoaded && isFiltering ? (
        <Text
          style={[
            typography.footnote,
            styles.emptyText,
            { color: palette.labelTertiary, marginHorizontal: sidePad },
          ]}
        >
          {t('没有找到匹配的成员')}
        </Text>
      ) : membersLoaded && showTeams ? (
        <Text
          style={[
            typography.footnote,
            styles.emptyText,
            { color: palette.labelTertiary, marginHorizontal: sidePad },
          ]}
        >
          {t('按分团浏览或输入关键词')}
        </Text>
      ) : null}

      {selectedMember && !collapsible ? (
        <Text
          style={[
            typography.footnote,
            styles.selectedBar,
            { color: palette.tint, marginHorizontal: sidePad },
          ]}
        >
          {t('已选成员：')}
          {selectedMember.ownerName}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginVertical: 4 },
  wrapCompact: { marginVertical: 0 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchBar: { flex: 1, marginBottom: 4 },
  teamBar: { marginTop: 6, marginBottom: 4 },
  quickWrap: { gap: 4, marginTop: 4 },
  quickSection: { marginTop: 2 },
  quickHead: {
    marginTop: 10,
    marginBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickHeadTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionHint: { fontSize: 16, fontWeight: '700' },
  sectionCountBadge: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 10,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionCountBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  quickLoadingText: { fontSize: 12, paddingVertical: 6 },
  loading: { paddingVertical: 8 },
  horizontalScroll: { marginVertical: -8, overflow: 'visible' },
  flushHorizontalScroll: { marginHorizontal: -16 },
  chipList: { paddingVertical: 14, gap: 8, alignItems: 'center' },
  compactGlassShadow: {
    borderRadius: 18,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  compactGlassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    overflow: 'visible',
  },
  compactAndroidPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  compactNameText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  compactTeamBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  compactTeamBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    includeFontPadding: false,
  },
  memberCardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minWidth: 140,
    paddingHorizontal: 13,
    paddingVertical: 8,
    minHeight: 48,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  chipAvatar: { width: 30, height: 30, borderRadius: 15, borderCurve: 'continuous' },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  chipTextCol: { maxWidth: 148 },
  chipName: { fontSize: 13.5, fontWeight: '700' },
  chipTeam: { fontSize: 11, marginTop: 1.5 },
  emptyText: { marginTop: 6 },
  selectedBar: { marginTop: 4 },
  pickedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  pickedAvatar: { width: 38, height: 38, borderRadius: 19, borderCurve: 'continuous' },
  pickedMeta: { flex: 1, minWidth: 0 },
  pickedName: { fontSize: 15, fontWeight: '700' },
  pickedSub: { fontSize: 12, marginTop: 2 },
});
