import React, { useMemo } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { NetworkImage } from '../../components/NetworkImage';
import { useSafeAreaInsets } from '../../hooks/useSafeAreaInsets';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useI18n } from '../../i18n';
import { useDanmakuSettings } from '../../store/danmakuSettings';
import { fontFamily } from '../../theme';
import { AVATAR_THUMB_WIDTH } from '../../utils/imageThumb';
import { usePlayerStore } from '../store/playerStore';
import { PlayerMeta, PocketPlayerInfo } from '../types';
import { PocketCommentFeed } from './PlayerChrome';

interface Props {
  pocket?: PocketPlayerInfo;
  meta: PlayerMeta;
  isLive: boolean;
  hingeAngle: number;
  extraActions?: Array<{
    key: string;
    icon: string;
    label: string;
    active?: boolean;
    onPress: () => void;
  }>;
  barrageInput?: React.ReactNode;
  onClose?: () => void;
}

const TINT = '#ff6f91';

/**
 * Dedicated lower-half Tabletop Pose (Flex Mode) deck for half-folded iPhone Duo.
 * Hosts ALL player controls (close, host/audience/rank, original-vs-fill aspect toggle,
 * play/pause, danmaku, gift, more, PiP), scrollable live chat, and barrage input cleanly
 * below the physical hinge crease so the top video half stays 100% unobstructed.
 */
export function TabletopDeck({
  pocket,
  meta,
  isLive,
  hingeAngle,
  extraActions = [],
  barrageInput,
  onClose,
}: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const kbHeight = useKeyboardHeight(true);
  const state = usePlayerStore((s) => s.state);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const hideEnter = usePlayerStore((s) => s.hideEnter);
  const danmakuOn = usePlayerStore((s) => s.danmakuOn);
  const tabletopFill = usePlayerStore((s) => s.tabletopFill);
  const setState = usePlayerStore((s) => s.setState);
  const setSeekTarget = usePlayerStore((s) => s.setSeekTarget);
  const toggleDanmaku = usePlayerStore((s) => s.toggleDanmaku);
  const toggleTabletopFill = usePlayerStore((s) => s.toggleTabletopFill);
  const openTabletopMore = usePlayerStore((s) => s.openTabletopMore);
  const danmakuFontSize = useDanmakuSettings((s) => s.fontSize);

  const playing = state === 'playing';
  const togglePlay = () => {
    setState(playing ? 'paused' : 'playing');
  };
  const handleClose = () => {
    Keyboard.dismiss();
    if (onClose) onClose();
    else usePlayerStore.getState().close();
  };

  const comments = useMemo(() => {
    if (!pocket) return [];
    if (isLive) return pocket.comments ?? [];
    if (!pocket.replayComments?.length) return [];
    return pocket.replayComments
      .filter((c) => c.time <= position)
      .slice(-80)
      .map((c, idx) => ({
        id: `${c.time}-${idx}`,
        text: c.text,
        nick: c.nick,
        level: c.level,
        userId: c.userId,
        avatar: c.avatar,
      }));
  }, [pocket, isLive, position]);

  const giftAction = extraActions.find((a) => a.key === 'gift');
  const pipAction = extraActions.find((a) => a.key === 'pip');
  const validAngle = hingeAngle >= 20 && hingeAngle <= 170 ? `${Math.round(hingeAngle)}°` : '';

  return (
    <View
      style={[
        styles.deck,
        {
          paddingLeft: Math.max(16, insets.left + 12),
          paddingRight: Math.max(16, insets.right + 12),
          paddingBottom: kbHeight > 0 ? kbHeight + 8 : Math.max(14, insets.bottom + 8),
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.hostCluster}
            disabled={!pocket?.onHostPress}
            onPress={pocket?.onHostPress}
            activeOpacity={0.8}
          >
            {pocket?.avatar ? (
              <NetworkImage
                source={{ uri: pocket.avatar }}
                thumbnail={AVATAR_THUMB_WIDTH}
                fallbackIcon="account"
                style={styles.hostAvatar}
              />
            ) : null}
            <View style={styles.poseChip}>
              <MaterialCommunityIcons name="laptop" size={12} color={TINT} />
              <Text style={styles.poseChipText}>
                {validAngle ? `${t('悬停模式')} · ${validAngle}` : t('悬停模式')}
              </Text>
            </View>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {pocket?.name || meta.title || t('实时互动')}
            </Text>
          </TouchableOpacity>
          {pocket?.announcement && pocket?.onAnnouncementPress ? (
            <TouchableOpacity
              style={styles.announcePill}
              onPress={pocket.onAnnouncementPress}
              activeOpacity={0.8}
              accessibilityLabel={t('公告')}
            >
              <MaterialCommunityIcons name="bullhorn" size={13} color="#fff" />
              <Text style={styles.audienceText} numberOfLines={1}>
                {t('公告')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {pocket?.audience ? (
            <TouchableOpacity
              style={styles.audiencePill}
              disabled={!pocket.onRankPress}
              onPress={pocket.onRankPress}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="account-group-outline" size={13} color="rgba(255,255,255,0.8)" />
              <Text style={styles.audienceText} numberOfLines={1}>
                {pocket.audience}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.aspectChip, tabletopFill && styles.iconBtnActive]}
            onPress={toggleTabletopFill}
            activeOpacity={0.8}
            accessibilityLabel={tabletopFill ? t('撑满画面') : t('保持原比例')}
          >
            <MaterialCommunityIcons
              name={tabletopFill ? 'arrow-collapse' : 'arrow-expand'}
              size={14}
              color={tabletopFill ? TINT : 'rgba(255,255,255,0.85)'}
            />
            <Text style={[styles.aspectChipText, tabletopFill && styles.aspectChipTextActive]}>
              {tabletopFill ? t('撑满画面') : t('保持原比例')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={togglePlay}
            activeOpacity={0.8}
            accessibilityLabel={playing ? t('暂停') : t('播放')}
          >
            <MaterialCommunityIcons name={playing ? 'pause' : 'play'} size={18} color="#fff" />
          </TouchableOpacity>
          {pocket ? (
            <TouchableOpacity
              style={[styles.iconBtn, danmakuOn && styles.iconBtnActive]}
              onPress={toggleDanmaku}
              activeOpacity={0.8}
              accessibilityLabel={danmakuOn ? t('屏蔽弹幕') : t('显示弹幕')}
            >
              <MaterialCommunityIcons
                name={danmakuOn ? 'comment-text-multiple' : 'comment-off-outline'}
                size={17}
                color={danmakuOn ? TINT : 'rgba(255,255,255,0.75)'}
              />
            </TouchableOpacity>
          ) : null}
          {giftAction ? (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={giftAction.onPress}
              activeOpacity={0.8}
              accessibilityLabel={t('礼物')}
            >
              <MaterialCommunityIcons name="gift-outline" size={18} color={TINT} />
            </TouchableOpacity>
          ) : null}
          {pipAction ? (
            <TouchableOpacity
              style={styles.iconBtn}
              onPress={pipAction.onPress}
              activeOpacity={0.8}
              accessibilityLabel={t('小窗')}
            >
              <MaterialCommunityIcons
                name="picture-in-picture-bottom-right-outline"
                size={17}
                color="rgba(255,255,255,0.88)"
              />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={openTabletopMore}
            activeOpacity={0.8}
            accessibilityLabel={t('更多')}
          >
            <MaterialCommunityIcons name="dots-horizontal" size={18} color="rgba(255,255,255,0.9)" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            onPress={handleClose}
            activeOpacity={0.8}
            accessibilityLabel={t('关闭')}
          >
            <MaterialCommunityIcons name="close" size={18} color="#fff" />
          </TouchableOpacity>
        </View>
      </View>

      {pocket ? (
        <Pressable
          style={styles.chatArea}
          onPress={() => {
            if (kbHeight > 0 || Keyboard.isVisible()) Keyboard.dismiss();
          }}
        >
          {danmakuOn && comments.length > 0 ? (
            <PocketCommentFeed
              comments={comments}
              onCommentPress={pocket.onCommentPress}
              hideEnter={hideEnter}
              fontSize={danmakuFontSize}
              opacity={1}
              bottom={0}
              inlineDeck
            />
          ) : (
            <View style={styles.emptyChat}>
              <MaterialCommunityIcons
                name="comment-processing-outline"
                size={24}
                color="rgba(255,255,255,0.32)"
              />
              <Text style={styles.emptyChatText}>{t('暂无弹幕')}</Text>
            </View>
          )}
        </Pressable>
      ) : (
        <View style={styles.vodPad}>
          {!isLive ? (
            <TouchableOpacity
              style={styles.scrubBtn}
              onPress={() => setSeekTarget(Math.max(0, position - 10))}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="rewind-10" size={26} color="#fff" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.bigPlayBtn}
            onPress={togglePlay}
            activeOpacity={0.85}
            accessibilityLabel={playing ? t('暂停') : t('播放')}
          >
            <MaterialCommunityIcons
              name={playing ? 'pause' : 'play'}
              size={34}
              color="#14151a"
              style={!playing ? { marginLeft: 4 } : undefined}
            />
          </TouchableOpacity>
          {!isLive ? (
            <TouchableOpacity
              style={styles.scrubBtn}
              onPress={() =>
                setSeekTarget(duration > 0 ? Math.min(duration, position + 10) : position + 10)
              }
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="fast-forward-10" size={26} color="#fff" />
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {barrageInput ? <View style={styles.inputRow}>{barrageInput}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  deck: {
    flex: 1,
    backgroundColor: '#0E0F14',
    paddingTop: 10,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hostCluster: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hostAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  poseChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255,111,145,0.16)',
  },
  poseChipText: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '700',
    color: TINT,
  },
  headerTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.9)',
  },
  audiencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  announcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  audienceText: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  aspectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  aspectChipText: {
    fontSize: 11,
    fontFamily: fontFamily.system,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.85)',
  },
  aspectChipTextActive: {
    color: TINT,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    backgroundColor: 'rgba(255,111,145,0.18)',
  },
  chatArea: {
    flex: 1,
    minHeight: 0,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.05)',
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emptyChat: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyChatText: {
    fontSize: 13,
    fontFamily: fontFamily.system,
    color: 'rgba(255,255,255,0.45)',
  },
  vodPad: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  scrubBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bigPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputRow: {
    paddingTop: 2,
  },
});
