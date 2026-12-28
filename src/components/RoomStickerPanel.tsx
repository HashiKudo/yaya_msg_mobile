import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import pocketApi from '../api/pocket48';
import type { RoomSticker } from '../services/pocketNim/qchat';
import { usePalette, fontFamily } from '../theme';
import { useI18n } from '../i18n';
import { errorMessage, normalizeUrl, pickText, unwrapList } from '../utils/data';
import emojiAssets from '../utils/emojiAssets';
import { GlassBackdropProvider } from './GlassBackdropContext';
import { GlassSurface } from './GlassSurface';
import { NetworkImage } from './NetworkImage';
import { ALLOW_VIP_STICKERS, VIP_FEATURE_NOTICE } from '../constants/identityFeatures';

type Group = { name: string; vip: boolean; stickers: RoomSticker[] };
type Item = { key: string; emoji?: string; sticker?: RoomSticker };

export default function RoomStickerPanel({
  channelId,
  ownerId,
  onEmoji,
  onSticker,
  disabled,
}: {
  channelId: string;
  ownerId: string;
  onEmoji: (tag: string) => void;
  onSticker: (sticker: RoomSticker) => void;
  disabled: boolean;
}) {
  const palette = usePalette();
  const isDark = palette.name === 'dark';
  const { t } = useI18n();
  const { fontScale, height: windowHeight } = useWindowDimensions();
  const tabHeight = Math.max(42, Math.ceil(12 * fontScale * 2 + 18));
  const panelHeight = Math.min(204 + tabHeight, Math.max(168, Math.round(windowHeight * 0.42)));
  const [groups, setGroups] = useState<Group[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setGroups([]);
    setSelected(0);
    setLoading(true);
    setError('');
    (async () => {
      const room = await pocketApi.getRoomInfo(channelId).catch(() => null);
      const owner = pickText(
        room,
        ['content.channelInfo.ownerId', 'content.ownerId', 'data.channelInfo.ownerId'],
        ownerId,
      );
      const serverTypeValue = Number(
        pickText(
          room,
          [
            'content.groupServer.serverType',
            'content.channelInfo.serverType',
            'content.serverType',
            'data.groupServer.serverType',
            'data.channelInfo.serverType',
          ],
          '1',
        ),
      );
      const serverType = Number.isFinite(serverTypeValue) ? serverTypeValue : 1;
      const res = await pocketApi.getRoomExpressionList(owner, serverType);
      const next = unwrapList(res, ['content', 'content.list', 'data.content', 'data.list', 'list'])
        .map((group: any): Group => {
          const vip = Number(group?.vipStatus) === 1;
          const items = Array.isArray(group?.expressionSourceResp)
            ? group.expressionSourceResp
            : [];
          return {
            name: String(group?.typeName || t('表情包')),
            vip,
            stickers: items
              .map((item: any) => ({
                sourceName: String(item?.sourceName || ''),
                sourcePath: String(item?.sourcePath || ''),
                width: Number(item?.width) || 0,
                height: Number(item?.height) || 0,
                vip,
              }))
              .filter((item: RoomSticker) => !!item.sourcePath),
          };
        })
        .filter((group: Group) => group.stickers.length > 0 && (!group.vip || ALLOW_VIP_STICKERS));
      if (alive) setGroups(next);
    })()
      .catch((err) => {
        if (alive) setError(errorMessage(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [channelId, ownerId, t]);

  const items = useMemo<Item[]>(
    () =>
      selected === 0
        ? Object.keys(emojiAssets).map((emoji) => ({ key: emoji, emoji }))
        : (groups[selected - 1]?.stickers || []).map((sticker, i) => ({
            key: `${i}-${sticker.sourcePath}`,
            sticker,
          })),
    [groups, selected],
  );

  const idleTabBg = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.075)';
  const noticeBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)';

  const body = (
    <View style={styles.inner}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.tabs, { height: tabHeight }]}
        contentContainerStyle={styles.tabContent}
      >
        {[t('基础表情'), ...groups.map((g) => `${g.name}${g.vip ? ' · VIP' : ''}`)].map(
          (name, i) => (
            <TouchableOpacity
              key={`${i}-${name}`}
              onPress={() => setSelected(i)}
              activeOpacity={0.78}
              style={[
                styles.tab,
                { backgroundColor: selected === i ? palette.tint : idleTabBg },
              ]}
            >
              <Text
                style={{
                  color: selected === i ? palette.onTint : palette.label,
                  fontSize: 12,
                  fontWeight: selected === i ? '700' : '600',
                  fontFamily: fontFamily.system,
                }}
                numberOfLines={1}
              >
                {name}
              </Text>
            </TouchableOpacity>
          ),
        )}
        {loading ? <ActivityIndicator size="small" color={palette.tint} /> : null}
      </ScrollView>
      <View style={[styles.divider, { backgroundColor: palette.hairline }]} />
      {error ? (
        <Text
          style={{
            color: palette.labelSecondary,
            fontSize: 11,
            fontFamily: fontFamily.system,
            marginHorizontal: 10,
            marginTop: 6,
          }}
          numberOfLines={1}
        >
          {t('表情包加载失败')}：{error}
        </Text>
      ) : null}
      {selected > 0 && groups[selected - 1]?.vip ? (
        <View style={[styles.noticePill, { backgroundColor: noticeBg }]}>
          <Text
            style={{
              color: palette.labelSecondary,
              fontSize: 10.5,
              lineHeight: 15,
              fontFamily: fontFamily.system,
            }}
          >
            免责声明：{VIP_FEATURE_NOTICE}
          </Text>
        </View>
      ) : null}
      <FlatList
        key={selected === 0 ? 'emoji' : 'stickers'}
        data={items}
        numColumns={5}
        keyExtractor={(item) => item.key}
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.gridContent}
        initialNumToRender={20}
        windowSize={3}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.cell}
            disabled={disabled}
            activeOpacity={0.7}
            onPress={() =>
              item.emoji ? onEmoji(item.emoji) : item.sticker && onSticker(item.sticker)
            }
            accessibilityLabel={item.emoji || item.sticker?.sourceName || t('发送表情包')}
          >
            {item.emoji ? (
              <Image
                source={emojiAssets[item.emoji]}
                style={selected === 0 ? styles.emoji : styles.sticker}
                resizeMode="contain"
              />
            ) : (
              <NetworkImage
                source={{ uri: normalizeUrl(item.sticker?.sourcePath) }}
                style={selected === 0 ? styles.emoji : styles.sticker}
                resizeMode="contain"
                fallback={false}
              />
            )}
          </TouchableOpacity>
        )}
      />
    </View>
  );

  if (Platform.OS === 'ios') {
    return (
      <View
        style={[
          styles.panel,
          styles.iosShadow,
          {
            height: panelHeight,
            shadowColor: isDark ? '#000000' : '#1E2436',
          },
        ]}
      >
        <LiquidGlassView
          variant="regular"
          interactive={false}
          borderRadius={24}
          tintColor={isDark ? 'rgba(22,24,32,0.72)' : 'rgba(248,248,252,0.82)'}
          style={[styles.iosGlassCard, { height: panelHeight }]}
        >
          <GlassBackdropProvider>{body}</GlassBackdropProvider>
        </LiquidGlassView>
      </View>
    );
  }

  return (
    <GlassSurface
      role="modal"
      radius={24}
      frostedOnly
      style={[
        styles.panel,
        styles.androidCard,
        {
          height: panelHeight,
          borderColor: palette.hairline,
        },
      ]}
    >
      {body}
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  panel: {
    width: '100%',
  },
  iosShadow: {
    borderRadius: 24,
    borderCurve: 'continuous',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
  },
  iosGlassCard: {
    width: '100%',
    overflow: 'visible',
  },
  androidCard: {
    overflow: 'hidden',
  },
  inner: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 6,
  },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tabContent: { alignItems: 'center', gap: 6, paddingVertical: 5, paddingHorizontal: 2 },
  tab: {
    borderRadius: 15,
    borderCurve: 'continuous',
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 2,
    marginBottom: 4,
  },
  noticePill: {
    marginHorizontal: 2,
    marginTop: 2,
    marginBottom: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  gridContent: {
    paddingBottom: 6,
  },
  cell: { width: '20%', height: 60, alignItems: 'center', justifyContent: 'center' },
  emoji: { width: 32, height: 32 },
  sticker: { width: 50, height: 50 },
});
