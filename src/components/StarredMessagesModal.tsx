import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { LiquidGlassView } from 'react-native-liquid-glassmorphism';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useI18n } from '../i18n';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { useSafeAreaInsets } from '../hooks/useSafeAreaInsets';
import { enqueueDownload } from '../services/downloads';
import {
  buildChatExportMarkdown,
  ensureStarredVoicesCached,
  exportMarkdownFile,
  formatStarredSourceLabel,
  useStarredMessagesStore,
  type StarredMessage,
} from '../services/starredMessages';
import { useVoiceAsrStore } from '../services/voiceAsr';
import { useUiStore } from '../store';
import { fontFamily, usePalette } from '../theme';
import { formatTimestamp } from '../utils/format';
import { IosLiquidSheet } from './IosLiquidSheet';
import { LiquidGlassCloseButton } from './LiquidGlassCloseButton';
import { ScalePressable } from './Motion';
import { NetworkImage } from './NetworkImage';
import { SearchBar } from './SearchBar';
import { VoiceMessageBar } from './VoiceMessageBar';

type SourceFilter = 'all' | 'room' | 'pm' | 'voice';

export function StarredMessagesModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
  const kbHeight = useKeyboardHeight(visible);
  const showToast = useUiStore((s) => s.showToast);
  const items = useStarredMessagesStore((s) => s.items);
  const removeStar = useStarredMessagesStore((s) => s.removeStar);
  const asrTranscripts = useVoiceAsrStore((s) => s.transcriptsByUrl);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [query, setQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<string>('');

  useEffect(() => {
    if (visible) {
      void useStarredMessagesStore
        .getState()
        .hydrate()
        .then(() => ensureStarredVoicesCached());
    } else {
      setPreviewImage('');
    }
  }, [visible]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (sourceFilter === 'voice') {
        if (!item.voiceUrl && !item.voiceLocalUri) return false;
      } else if (sourceFilter !== 'all' && item.source !== sourceFilter) {
        return false;
      }
      if (!q) return true;
      const liveTranscript = item.voiceUrl ? asrTranscripts[item.voiceUrl]?.text || '' : '';
      const hay =
        `${item.roomName} ${item.senderName} ${item.text} ${item.voiceTranscript || ''} ${liveTranscript}`.toLowerCase();
      return hay.includes(q);
    });
  }, [asrTranscripts, items, query, sourceFilter]);

  const handleExportAll = () => {
    if (!filtered.length) {
      showToast(t('暂无可导出的收藏内容'));
      return;
    }
    const md = buildChatExportMarkdown({
      title: t('收藏夹'),
      subtitle: t('共 {count} 条精选记录', { count: filtered.length }),
      items: filtered.map((item) => {
        const liveTranscript = item.voiceUrl ? asrTranscripts[item.voiceUrl]?.text : undefined;
        return {
          sender: formatStarredSourceLabel(item.roomName, item.senderName),
          time: formatTimestamp(item.createdAt || item.starredAt),
          text: item.text,
          transcript: liveTranscript || item.voiceTranscript,
          mediaLabel:
            item.voiceUrl || item.voiceLocalUri
              ? t('语音')
              : item.imageUrl
                ? t('图片')
                : item.videoUrl
                  ? t('视频')
                  : undefined,
        };
      }),
    });
    void exportMarkdownFile('yaya-starred-quotes', md)
      .then((mode) => {
        if (mode === 'copied') showToast(t('已复制收藏 Markdown 到剪贴板'));
      })
      .catch(() => showToast(t('导出失败')));
  };

  const handleSaveVoice = useCallback(
    (item: StarredMessage) => {
      const targetUrl = item.voiceUrl || item.voiceLocalUri || '';
      if (!targetUrl) return;
      const label = formatStarredSourceLabel(item.roomName, item.senderName) || t('语音');
      const stamp = formatTimestamp(item.createdAt || item.starredAt).replace(/[:\s/]+/g, '-');
      void enqueueDownload({
        type: 'voice',
        url: targetUrl,
        name: `${label}_${stamp}`,
      })
        .then(() => showToast(t('已加入下载队列')))
        .catch(() => showToast(t('导出失败')));
    },
    [showToast, t],
  );

  if (!visible) return null;

  const isIos = Platform.OS === 'ios';
  const isDark = palette.name === 'dark';
  const fieldBg = isIos
    ? isDark
      ? 'rgba(255,255,255,0.09)'
      : 'rgba(15,23,42,0.055)'
    : palette.fill2;
  const subtleBtnBg = isIos
    ? isDark
      ? 'rgba(255,255,255,0.13)'
      : 'rgba(15,23,42,0.08)'
    : palette.fill3;
  const iosListHeight = Math.max(
    220,
    Math.min(Math.round(screenH * 0.56), 460) - (kbHeight > 0 ? Math.min(kbHeight, 180) : 0),
  );

  const sheetBody = (
    <>
      <View style={styles.header}>
        <Text style={[styles.title, { color: palette.label }]}>{t('收藏夹')}</Text>
        <View style={styles.headerRight}>
          {isIos ? (
            <ScalePressable
              pressedScale={0.95}
              onPress={handleExportAll}
              accessibilityRole="button"
              accessibilityLabel={t('导出全部')}
              style={styles.exportGlassShadow}
            >
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={17}
                tintColor={palette.tintSoft}
                style={styles.exportBtnIos}
              >
                <MaterialCommunityIcons name="export-variant" size={15} color={palette.tint} />
                <Text style={[styles.exportBtnText, { color: palette.tint }]}>{t('导出全部')}</Text>
              </LiquidGlassView>
            </ScalePressable>
          ) : (
            <ScalePressable
              pressedScale={0.95}
              onPress={handleExportAll}
              style={[styles.exportBtn, { backgroundColor: palette.tintSoft }]}
            >
              <MaterialCommunityIcons name="export-variant" size={15} color={palette.tint} />
              <Text style={[styles.exportBtnText, { color: palette.tint }]}>{t('导出全部')}</Text>
            </ScalePressable>
          )}
          <LiquidGlassCloseButton onPress={onClose} />
        </View>
      </View>

      <SearchBar
        value={query}
        onChangeText={setQuery}
        placeholder={t('搜索收藏、成员或语音转写…')}
        forceGlass
        style={{ marginBottom: 12 }}
      />

      <View style={styles.filterRow}>
        {(
          [
            { key: 'all', label: t('全部') },
            { key: 'room', label: t('房间') },
            { key: 'pm', label: t('私信') },
            { key: 'voice', label: t('语音') },
          ] as const
        ).map((opt) => {
          const active = sourceFilter === opt.key;
          return (
            <ScalePressable
              key={opt.key}
              pressedScale={0.95}
              onPress={() => setSourceFilter(opt.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? palette.tint : fieldBg,
                  borderColor: active ? palette.tint : isIos ? 'transparent' : palette.innerStroke,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: active ? palette.onTint : palette.labelSecondary },
                ]}
              >
                {opt.label}
              </Text>
            </ScalePressable>
          );
        })}
      </View>

      {filtered.length === 0 ? (
        <View style={[styles.emptyBox, isIos && { flex: 0, minHeight: 200 }]}>
          <MaterialCommunityIcons
            name={items.length > 0 ? 'filter-off-outline' : 'star-outline'}
            size={34}
            color={palette.labelTertiary}
          />
          <Text style={[styles.emptyText, { color: palette.labelTertiary }]}>
            {items.length > 0
              ? t('当前筛选暂无收藏')
              : t('长按房间或私信消息点击「收藏」，即可保存至此')}
          </Text>
          {items.length > 0 ? (
            <ScalePressable
              pressedScale={0.95}
              onPress={() => {
                setSourceFilter('all');
                setQuery('');
              }}
              style={[styles.exportBtn, { backgroundColor: palette.tintSoft }]}
            >
              <Text style={[styles.exportBtnText, { color: palette.tint }]}>{t('查看全部')}</Text>
            </ScalePressable>
          ) : null}
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item: StarredMessage) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          style={isIos ? { height: iosListHeight } : undefined}
          contentContainerStyle={styles.listContent}
          renderItem={({ item }) => {
            const playableVoiceUrl = item.voiceLocalUri || item.voiceUrl || '';
            const asrKey = item.voiceUrl || item.voiceLocalUri || '';
            const liveTranscript = asrKey ? asrTranscripts[asrKey]?.text || '' : '';
            const effectiveTranscript = liveTranscript || item.voiceTranscript || '';
            const copyBody = [item.text, effectiveTranscript].filter(Boolean).join('\n');
            const showStaticTranscript = Boolean(
              item.voiceTranscript && (!playableVoiceUrl || !liveTranscript),
            );
            const hasAnyMediaOrText = Boolean(
              item.text ||
                playableVoiceUrl ||
                item.imageUrl ||
                item.videoUrl ||
                item.voiceTranscript,
            );
            const sourceTitle = formatStarredSourceLabel(item.roomName, item.senderName);
            return (
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: fieldBg,
                    borderColor: isIos ? 'transparent' : palette.innerStroke,
                  },
                ]}
              >
                <View style={styles.cardTop}>
                  <View style={styles.cardTopLeft}>
                    <Text style={[styles.cardSource, { color: palette.tint }]} numberOfLines={1}>
                      {sourceTitle}
                    </Text>
                    {item.voiceLocalUri ? (
                      <View style={[styles.cachedBadge, { backgroundColor: palette.tintSoft }]}>
                        <MaterialCommunityIcons
                          name="check-circle-outline"
                          size={11}
                          color={palette.tint}
                        />
                        <Text style={[styles.cachedBadgeText, { color: palette.tint }]}>
                          {t('已缓存')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.cardTime, { color: palette.labelTertiary }]}>
                    {formatTimestamp(item.createdAt || item.starredAt)}
                  </Text>
                </View>
                {item.text ? (
                  <Text style={[styles.cardText, { color: palette.label }]}>{item.text}</Text>
                ) : null}
                {playableVoiceUrl ? (
                  <VoiceMessageBar
                    url={playableVoiceUrl}
                    asrUrl={asrKey}
                    duration={item.voiceDuration}
                    glass={isIos}
                    fullWidth
                    asrScene={item.source === 'pm' ? 'pm' : 'room'}
                  />
                ) : null}
                {showStaticTranscript ? (
                  <View style={[styles.transcriptBox, { borderLeftColor: palette.tint }]}>
                    <Text style={[styles.transcriptText, { color: palette.labelSecondary }]}>
                      {item.voiceTranscript}
                    </Text>
                  </View>
                ) : null}
                {item.imageUrl ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => setPreviewImage(item.imageUrl || '')}
                    style={styles.imageThumbWrap}
                  >
                    <NetworkImage
                      source={{ uri: item.imageUrl }}
                      style={[styles.imageThumb, { backgroundColor: palette.fill3 }]}
                      resizeMode="cover"
                    />
                  </TouchableOpacity>
                ) : null}
                {item.videoUrl ? (
                  <ScalePressable
                    pressedScale={0.96}
                    onPress={() => {
                      if (item.videoUrl) void Linking.openURL(item.videoUrl).catch(() => {});
                    }}
                    style={[
                      styles.videoPill,
                      { backgroundColor: subtleBtnBg, borderColor: palette.innerStroke },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name="play-circle-outline"
                      size={18}
                      color={palette.tint}
                    />
                    <Text style={[styles.videoPillText, { color: palette.label }]}>
                      {t('视频')}
                    </Text>
                  </ScalePressable>
                ) : null}
                {!hasAnyMediaOrText ? (
                  <View style={[styles.fallbackPill, { backgroundColor: subtleBtnBg }]}>
                    <MaterialCommunityIcons
                      name="file-outline"
                      size={14}
                      color={palette.labelTertiary}
                    />
                    <Text style={[styles.fallbackText, { color: palette.labelTertiary }]}>
                      {t('媒体消息')}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.cardActions}>
                  {playableVoiceUrl ? (
                    <ScalePressable
                      pressedScale={0.94}
                      onPress={() => handleSaveVoice(item)}
                      style={[styles.cardBtn, { backgroundColor: subtleBtnBg }]}
                    >
                      <MaterialCommunityIcons
                        name="download-outline"
                        size={13}
                        color={palette.labelSecondary}
                      />
                      <Text style={[styles.cardBtnText, { color: palette.labelSecondary }]}>
                        {t('保存')}
                      </Text>
                    </ScalePressable>
                  ) : null}
                  {copyBody ? (
                    <ScalePressable
                      pressedScale={0.94}
                      onPress={() => {
                        Clipboard.setString(copyBody);
                        showToast(t('已复制'));
                      }}
                      style={[styles.cardBtn, { backgroundColor: subtleBtnBg }]}
                    >
                      <MaterialCommunityIcons
                        name="content-copy"
                        size={13}
                        color={palette.labelSecondary}
                      />
                      <Text style={[styles.cardBtnText, { color: palette.labelSecondary }]}>
                        {t('复制')}
                      </Text>
                    </ScalePressable>
                  ) : null}
                  <ScalePressable
                    pressedScale={0.94}
                    onPress={() => void removeStar(item.id)}
                    style={styles.cardBtn}
                  >
                    <MaterialCommunityIcons
                      name="star-off-outline"
                      size={14}
                      color={palette.danger}
                    />
                    <Text style={[styles.cardBtnText, { color: palette.danger }]}>{t('移除')}</Text>
                  </ScalePressable>
                </View>
              </View>
            );
          }}
        />
      )}
    </>
  );

  const previewModal = (
    <Modal
      visible={Boolean(previewImage)}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => setPreviewImage('')}
    >
      {previewImage ? (
        <View style={styles.previewOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setPreviewImage('')}
          />
          <NetworkImage
            source={{ uri: previewImage }}
            style={styles.previewFullImage}
            resizeMode="contain"
          />
          <View style={[styles.previewCloseWrap, { top: Math.max(44, insets.top + 12) }]}>
            <LiquidGlassCloseButton onPress={() => setPreviewImage('')} iconColor="#FFFFFF" />
          </View>
        </View>
      ) : null}
    </Modal>
  );

  if (isIos) {
    return (
      <>
        <IosLiquidSheet
          visible={visible}
          onClose={() => {
            if (previewImage) {
              setPreviewImage('');
              return;
            }
            onClose();
          }}
          scrollable={false}
          maxHeightRatio={0.84}
          contentStyle={kbHeight > 0 ? { paddingBottom: kbHeight + 12 } : undefined}
        >
          {sheetBody}
        </IosLiquidSheet>
        {previewModal}
      </>
    );
  }

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="slide"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => {
          if (previewImage) {
            setPreviewImage('');
            return;
          }
          onClose();
        }}
      >
        <View style={styles.shade}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
          <View
            style={[
              styles.panel,
              {
                backgroundColor: palette.surfaceElevated,
                paddingBottom: kbHeight > 0 ? kbHeight + 12 : Math.max(20, insets.bottom + 12),
              },
            ]}
          >
            <View style={[styles.handleBar, { backgroundColor: palette.fill3 }]} />
            {sheetBody}
          </View>
        </View>
      </Modal>
      {previewModal}
    </>
  );
}

const styles = StyleSheet.create({
  shade: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.48)',
    justifyContent: 'flex-end',
  },
  panel: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderCurve: 'continuous',
    paddingTop: 12,
    paddingHorizontal: 16,
    maxHeight: '88%',
    minHeight: '55%',
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
    borderCurve: 'continuous',
    alignSelf: 'center',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontSize: 17,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  exportGlassShadow: {
    borderRadius: 17,
    borderCurve: 'continuous',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  exportBtnIos: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 13,
    overflow: 'visible',
  },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    borderCurve: 'continuous',
  },
  exportBtnText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  filterChip: {
    height: 36,
    paddingHorizontal: 18,
    borderRadius: 18,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipText: {
    fontSize: 13.5,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  listContent: {
    gap: 10,
    paddingBottom: 14,
  },
  card: {
    borderRadius: 14,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTopLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  cardSource: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  cachedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    borderCurve: 'continuous',
  },
  cachedBadgeText: {
    fontSize: 10,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  cardTime: {
    fontSize: 11,
    fontFamily: fontFamily.system,
  },
  cardText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fontFamily.system,
  },
  transcriptBox: {
    borderLeftWidth: 2,
    paddingLeft: 8,
  },
  transcriptText: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fontFamily.system,
  },
  imageThumbWrap: {
    alignSelf: 'flex-start',
  },
  imageThumb: {
    width: 168,
    height: 168,
    borderRadius: 12,
    borderCurve: 'continuous',
  },
  videoPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
  },
  videoPillText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  fallbackPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderCurve: 'continuous',
  },
  fallbackText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2,
  },
  cardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderCurve: 'continuous',
  },
  cardBtnText: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '600',
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 10,
  },
  emptyText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  previewOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50,
  },
  previewFullImage: {
    width: '100%',
    height: '82%',
  },
  previewCloseWrap: {
    position: 'absolute',
    right: 18,
  },
});
