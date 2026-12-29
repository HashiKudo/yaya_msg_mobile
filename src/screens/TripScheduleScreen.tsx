import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import pocketApi from '../api/pocket48';
import { useI18n } from '../i18n';
import { usePalette, fontFamily, radii } from '../theme';
import { unwrapList, errorMessage } from '../utils/data';
import { insertCalendarEvent, isCalendarExportAvailable } from '../native/CalendarExport';
import { buildTripCalendarPayload } from '../utils/calendarExport';
import { useMemberStore, useSettingsStore, useUiStore } from '../store';
import {
  fetchFollowedIdsShared,
  hydrateFollowedIdsShared,
  peekFollowedIdsShared,
  subscribeFollowedIds,
} from '../services/pocketSharedData';
import ScreenHeader from '../components/ScreenHeader';
import { HeaderAction } from '../components/HeaderAction';
import { SearchBar } from '../components/SearchBar';
import { Skeleton } from '../components/Skeleton';
import { PerfFlatList } from '../components/PerfFlatList';
import { GlassSurface } from '../components/GlassSurface';
import { GlassSegmented } from '../components/GlassSegmented';
import { NativeLiquidMenuTrigger } from '../components/NativeLiquidMenu';
import { ScalePressable } from '../components/Motion';
import { EmptyState, ErrorState } from '../components/StateViews';
import { useDockInset } from '../hooks/useDockInset';

type ScheduleTab = 'trip' | 'performance';

const GROUP_OPTIONS = [
  { key: '0', label: '全部' },
  { key: '10', label: 'SNH48' },
  { key: '12', label: 'GNZ48' },
  { key: '11', label: 'BEJ48' },
  { key: '14', label: 'CKG48' },
  { key: '21', label: 'CGT48' },
];

function normalizeFollowName(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:snh48|gnz48|bej48|ckg48|cgt48|shy48)[-_ ]+/i, '')
    .trim();
}

function ScheduleSkeletonList() {
  return (
    <View style={styles.skeletonWrap}>
      {[0, 1, 2, 3].map((idx) => (
        <GlassSurface key={idx} radius={radii.lg} role="card" frostedOnly style={styles.card}>
          <View style={styles.cardRow}>
            <View style={styles.cardMainCol}>
              <Skeleton width="80%" height={16} radius={8} />
              <Skeleton width="52%" height={12} radius={6} />
              <Skeleton width="68%" height={12} radius={6} />
            </View>
            <Skeleton width={76} height={30} radius={15} />
          </View>
        </GlassSurface>
      ))}
    </View>
  );
}

export default function TripScheduleScreen() {
  const navigation = useNavigation();
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const isIos = Platform.OS === 'ios';
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const stagePadStyle = styles.pagePad;
  const bottomInset = useDockInset(24, true, 'TripScheduleScreen');
  const showToast = useUiStore((s) => s.showToast);
  const p48Token = useSettingsStore((s) => s.settings.p48Token);
  const members = useMemberStore((s) => s.members);

  const [tab, setTab] = useState<ScheduleTab>('trip');
  const [groupId, setGroupId] = useState<string>('0');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [onlyFollowed, setOnlyFollowed] = useState(false);
  const [followedSet, setFollowedSet] = useState<Set<string>>(() =>
    peekFollowedIdsShared(p48Token),
  );
  const [items, setItems] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const reqSeqRef = useRef(0);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const loadSchedule = useCallback(
    async (isRefresh = false) => {
      const seq = ++reqSeqRef.current;
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setItems([]);
        setLoading(true);
      }
      setError('');
      try {
        const gid = Number(groupId) || 0;
        const res =
          tab === 'trip'
            ? await pocketApi.getTripList({ groupId: gid, lastTime: '0', isMore: false })
            : await pocketApi.getSeinePerformanceList(gid, 0);
        if (seq !== reqSeqRef.current) return;
        const list = unwrapList(res, [
          'content.tripList',
          'content.trips',
          'content.list',
          'content.data',
          'content.performList',
          'content.activityList',
          'data.list',
          'data',
          'list',
        ]) as Record<string, any>[];
        setItems(list.filter(Boolean));
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        const msg = errorMessage(err);
        setError(msg);
        if (isRefresh && itemsRef.current.length > 0) {
          useUiStore.getState().showToast(t('加载失败：{msg}', { msg }));
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [groupId, tab, t],
  );

  useEffect(() => {
    void loadSchedule(false);
  }, [loadSchedule]);

  useEffect(() => {
    const tk = String(p48Token || '').trim();
    if (!tk) {
      setFollowedSet(new Set());
      setOnlyFollowed(false);
      return;
    }
    let alive = true;
    setFollowedSet(peekFollowedIdsShared(tk));
    const unsub = subscribeFollowedIds((ids, targetTk) => {
      if (!alive || targetTk !== tk) return;
      setFollowedSet(new Set(Array.from(ids).map(String)));
    });
    hydrateFollowedIdsShared(tk)
      .then((res) => {
        if (!alive) return;
        const next = new Set(Array.from(res.ids).map(String));
        setFollowedSet(next);
        if (next.size === 0) {
          void fetchFollowedIdsShared(tk)
            .then((fresh) => {
              if (!alive) return;
              setFollowedSet(new Set(Array.from(fresh).map(String)));
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      unsub();
    };
  }, [p48Token]);

  const hasFollowedAccess = Boolean(String(p48Token || '').trim()) || followedSet.size > 0;

  const followedNameData = useMemo(() => {
    const nameSet = new Set<string>();
    if (!followedSet.size || !members.length) {
      return { set: nameSet, list: [] as string[] };
    }
    const byId = new Map<string, (typeof members)[number]>();
    for (const m of members) {
      for (const rawId of [m.id, m.userId, m.memberId, m.account]) {
        const key = String(rawId || '').trim();
        if (key && !byId.has(key)) byId.set(key, m);
      }
    }
    followedSet.forEach((fid) => {
      const hit = byId.get(String(fid).trim());
      const norm = normalizeFollowName(String(hit?.ownerName || ''));
      if (norm) nameSet.add(norm);
    });
    return { set: nameSet, list: Array.from(nameSet) };
  }, [followedSet, members]);

  const filteredItems = useMemo(() => {
    let base = items;
    if (onlyFollowed && hasFollowedAccess) {
      if (followedNameData.set.size === 0) return [];
      base = base.filter((item) => {
        const rawMembers: unknown[] = Array.isArray(item.members) ? item.members : [];
        if (item.starName) rawMembers.push(item.starName);
        if (item.memberName) rawMembers.push(item.memberName);
        for (const raw of rawMembers) {
          const norm = normalizeFollowName(String(raw || ''));
          if (!norm) continue;
          if (followedNameData.set.has(norm)) return true;
          if (followedNameData.list.some((fn) => norm.includes(fn))) return true;
        }
        const titleText = [item.title, item.showName]
          .filter(Boolean)
          .map((v) => String(v).toLowerCase())
          .join(' ');
        if (titleText && followedNameData.list.some((fn) => titleText.includes(fn))) {
          return true;
        }
        return false;
      });
    }
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter((item) => {
      const membersText = Array.isArray(item.members) ? item.members.join(' ') : '';
      const hay = [
        item.title,
        item.showName,
        item.subtitle,
        item.description,
        item.location,
        item.address,
        item.showDate,
        item.date,
        membersText,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [followedNameData, hasFollowedAccess, items, onlyFollowed, query]);

  const handleAddToCalendar = useCallback(
    async (item: Record<string, any>) => {
      const payload = buildTripCalendarPayload(item);
      if (!payload) {
        showToast(t('该日程缺少有效时间，暂无法导入日历'));
        return;
      }
      if (!isCalendarExportAvailable) {
        showToast(t('当前平台暂不支持一键导出系统日历'));
        return;
      }
      try {
        await insertCalendarEvent(payload);
      } catch (err) {
        showToast(t('打开日历失败：{msg}', { msg: errorMessage(err) }));
      }
    },
    [showToast, t],
  );

  const renderItem = useCallback(
    ({ item }: { item: Record<string, any> }) => {
      const title = String(item.title || item.showName || item.subtitle || t('行程日程')).trim();
      const dateStr = String(item.showDate || item.date || '').trim();
      const timeStr = String(item.showTime || item.time || '').trim();
      const when = [dateStr, timeStr].filter(Boolean).join(' ');
      const location = String(item.location || item.address || '').trim();
      const subtitle = String(item.subtitle || item.description || item.liveText || '').trim();
      const members = Array.isArray(item.members)
        ? item.members.map((m: unknown) => String(m || '').trim()).filter(Boolean)
        : [];
      const ticketUrl = String(item.ticketUrl || item.jumpUrl || '').trim();
      const hasValidTime = !!buildTripCalendarPayload(item);

      return (
        <GlassSurface
          radius={radii.lg}
          role="card"
          frostedOnly
          style={[
            styles.card,
            {
              backgroundColor: 'transparent',
              borderColor: palette.innerStroke,
              borderWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <View style={styles.cardRow}>
            <View style={styles.cardMainCol}>
              <Text style={[styles.cardTitle, { color: palette.label }]} numberOfLines={2}>
                {title}
              </Text>
              {when ? (
                <View style={styles.metaRow}>
                  <MaterialCommunityIcons
                    name="clock-outline"
                    size={13}
                    color={palette.labelSecondary}
                  />
                  <Text style={[styles.metaText, { color: palette.labelSecondary }]} numberOfLines={1}>
                    {when}
                  </Text>
                </View>
              ) : null}
              {location ? (
                <View style={styles.metaRow}>
                  <MaterialCommunityIcons
                    name="map-marker-outline"
                    size={13}
                    color={palette.labelSecondary}
                  />
                  <Text style={[styles.metaText, { color: palette.labelSecondary }]} numberOfLines={1}>
                    {location}
                  </Text>
                </View>
              ) : null}
              {members.length > 0 ? (
                <Text style={[styles.membersText, { color: palette.labelSecondary }]} numberOfLines={2}>
                  {t('参与成员')}：{members.join('、')}
                </Text>
              ) : null}
              {subtitle && subtitle !== title ? (
                <Text style={[styles.subText, { color: palette.labelTertiary }]} numberOfLines={3}>
                  {subtitle}
                </Text>
              ) : null}
              {ticketUrl && /^https?:\/\//i.test(ticketUrl) ? (
                <ScalePressable
                  pressedScale={0.96}
                  onPress={() => void Linking.openURL(ticketUrl).catch(() => {})}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 8 }}
                  accessibilityRole="link"
                  accessibilityLabel={t('查看详情 / 购票')}
                  style={styles.linkBtn}
                >
                  <Text style={[styles.linkText, { color: palette.tint }]} numberOfLines={1}>
                    {t('查看详情 / 购票')}
                  </Text>
                  <MaterialCommunityIcons name="open-in-new" size={13} color={palette.tint} />
                </ScalePressable>
              ) : null}
            </View>
            {hasValidTime ? (
              isIos ? (
                <ScalePressable
                  onPress={() => void handleAddToCalendar(item)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={t('加入日历')}
                  style={styles.calendarGlassWrap}
                >
                  <LiquidGlassView
                    variant="regular"
                    interactive
                    borderRadius={16}
                    tintColor={isDark ? 'rgba(255,143,168,0.24)' : 'rgba(255,111,145,0.18)'}
                    style={styles.calendarBtnGlass}
                  >
                    <MaterialCommunityIcons name="calendar-plus" size={14} color={palette.tint} />
                    <Text style={[styles.calendarBtnText, { color: palette.tint }]}>
                      {t('加入日历')}
                    </Text>
                  </LiquidGlassView>
                </ScalePressable>
              ) : (
                <ScalePressable
                  pressedScale={0.93}
                  onPress={() => void handleAddToCalendar(item)}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={t('加入日历')}
                  style={[styles.calendarBtn, { backgroundColor: palette.tintSoft }]}
                >
                  <MaterialCommunityIcons name="calendar-plus" size={14} color={palette.tint} />
                  <Text style={[styles.calendarBtnText, { color: palette.tint }]}>
                    {t('加入日历')}
                  </Text>
                </ScalePressable>
              )
            ) : null}
          </View>
        </GlassSurface>
      );
    },
    [handleAddToCalendar, isDark, isIos, palette, t],
  );

  const activeGroupOpt =
    GROUP_OPTIONS.find((g) => g.key === groupId) ?? GROUP_OPTIONS[0];
  const groupFiltered = groupId !== '0';
  const groupBtnLabel = groupFiltered ? activeGroupOpt.label : t('全部');

  return (
    <View style={[styles.container, { paddingTop: insets.top ? 0 : 4 }]}>
      <ScreenHeader
        title={t('行程与公演')}
        onBack={() => navigation.goBack()}
        right={
          <>
            <HeaderAction
              icon="magnify"
              label={t('搜索')}
              active={searchOpen || query.trim().length > 0}
              onPress={() => {
                setSearchOpen((prev) => {
                  const next = !prev;
                  if (!next) setQuery('');
                  return next;
                });
              }}
            />
            {hasFollowedAccess ? (
              <HeaderAction
                icon={onlyFollowed ? 'heart' : 'heart-outline'}
                label={t('仅看关注')}
                active={onlyFollowed}
                onPress={() => setOnlyFollowed((prev) => !prev)}
              />
            ) : null}
          </>
        }
      />

      <View style={[styles.controlsWrap, stagePadStyle]}>
        <View style={styles.topControlsRow}>
          <View style={styles.segFlex}>
            <GlassSegmented
              options={[
                { key: 'trip', label: t('成员行程') },
                { key: 'performance', label: t('公演日程') },
              ]}
              value={tab}
              onChange={(k) => setTab(k as ScheduleTab)}
              height={36}
              frostedOnly={!isIos}
            />
          </View>
          <NativeLiquidMenuTrigger
            nativeGlass={isIos}
            glassCornerRadius={18}
            glassTintColor={groupFiltered ? palette.tintSoft : undefined}
            items={GROUP_OPTIONS.map((g) => ({
              key: g.key,
              label: t(g.label),
              selected: groupId === g.key,
              onPress: () => setGroupId(g.key),
            }))}
            fallbackAlign="right"
            fallbackWidth={176}
            accessibilityLabel={groupBtnLabel}
            style={styles.groupDropWrap}
          >
            {isIos ? (
              <View pointerEvents="none" style={styles.groupDropIos}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.groupDropText,
                    {
                      color: groupFiltered ? palette.tint : palette.label,
                      fontWeight: groupFiltered ? '700' : '600',
                    },
                  ]}
                >
                  {groupBtnLabel}
                </Text>
                <MaterialCommunityIcons
                  name="chevron-down"
                  size={15}
                  color={groupFiltered ? palette.tint : palette.labelTertiary}
                />
              </View>
            ) : (
              <View
                style={[
                  styles.groupDropAndroid,
                  {
                    backgroundColor: groupFiltered ? palette.tintSoft : palette.fill1,
                    borderColor: groupFiltered ? palette.tintBorder : palette.hairline,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.groupDropText,
                    { color: groupFiltered ? palette.tint : palette.labelSecondary },
                  ]}
                >
                  {groupBtnLabel}
                </Text>
                <MaterialCommunityIcons
                  name="chevron-down"
                  size={14}
                  color={groupFiltered ? palette.tint : palette.labelTertiary}
                />
              </View>
            )}
          </NativeLiquidMenuTrigger>
        </View>

        {searchOpen || query.length > 0 ? (
          <SearchBar
            value={query}
            onChangeText={setQuery}
            placeholder={t('搜索')}
            autoFocus={searchOpen}
            onClose={() => {
              setQuery('');
              setSearchOpen(false);
            }}
          />
        ) : null}
      </View>

      {loading && items.length === 0 ? (
        <View style={stagePadStyle}>
          <ScheduleSkeletonList />
        </View>
      ) : error && items.length === 0 ? (
        <View style={stagePadStyle}>
          <ErrorState title={t('加载失败')} hint={error} onAction={() => void loadSchedule(false)} />
        </View>
      ) : (
        <PerfFlatList
          data={filteredItems}
          keyExtractor={(it, idx) => String(it.id || it.showId || it.title || idx)}
          renderItem={renderItem}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.listContent,
            stagePadStyle,
            { paddingBottom: bottomInset },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadSchedule(true)}
              tintColor={palette.tint}
            />
          }
          ListEmptyComponent={
            <EmptyState
              icon="calendar-blank-outline"
              title={t('暂无行程或公演安排')}
              actionLabel={t('刷新')}
              onAction={() => void loadSchedule(false)}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  pagePad: { paddingHorizontal: 16 },
  controlsWrap: { gap: 8, marginBottom: 8 },
  topControlsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  segFlex: { flex: 1, minWidth: 0 },
  groupDropWrap: { flexShrink: 0 },
  groupDropIos: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    height: 36,
    paddingLeft: 12,
    paddingRight: 9,
    overflow: 'visible',
  },
  groupDropAndroid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    height: 36,
    paddingLeft: 12,
    paddingRight: 9,
    borderRadius: radii.pill,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  groupDropText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  skeletonWrap: { paddingTop: 4, gap: 10 },
  listContent: { paddingTop: 4, gap: 10 },
  card: {
    padding: 14,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  cardMainCol: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  cardTitle: {
    fontSize: 15,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    lineHeight: 21,
  },
  calendarGlassWrap: {
    flexShrink: 0,
    borderRadius: 16,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
  },
  calendarBtnGlass: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: 11,
    paddingVertical: 6,
    overflow: 'visible',
  },
  calendarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderCurve: 'continuous',
    flexShrink: 0,
  },
  calendarBtnText: {
    fontSize: 11.5,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    flex: 1,
  },
  membersText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    lineHeight: 17,
  },
  subText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    lineHeight: 17,
  },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    minHeight: 32,
    paddingVertical: 4,
  },
  linkText: {
    fontSize: 12.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
});
