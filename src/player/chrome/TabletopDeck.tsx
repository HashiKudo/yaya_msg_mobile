import React, { useMemo } from 'react';
import {
  Keyboard,
  Platform,
  PlatformColor,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LiquidGlassContainer, LiquidGlassView } from 'react-native-liquid-glassmorphism';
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
  /** True when PlayerScreen renders barrageInput in a keyboard-aware floating overlay. */
  reserveInputSpace?: boolean;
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
  reserveInputSpace = false,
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
  const setSeekTarget = usePlayerStore((s) => s.setSeekTarget);
  const toggleDanmaku = usePlayerStore((s) => s.toggleDanmaku);
  const toggleTabletopFill = usePlayerStore((s) => s.toggleTabletopFill);
  const openTabletopMore = usePlayerStore((s) => s.openTabletopMore);
  const danmakuFontSize = useDanmakuSettings((s) => s.fontSize);

  const isIos = Platform.OS === 'ios';
  const adaptiveFg = (isIos ? PlatformColor('label') : '#FFFFFF') as unknown as string;

  const playing = state === 'playing';
  const togglePlay = () => {
    const s = usePlayerStore.getState();
    if (s.state === 'playing') {
      s.setState('paused');
      return;
    }
    const isVod = s.source?.kind !== 'live';
    const nearEnd = s.duration > 0 && s.position >= s.duration - 0.35;
    if (isVod && (s.ended || nearEnd)) {
      s.setEnded(false);
      s.setPosition(0);
      s.setSeekTarget(0);
    }
    s.setState('playing');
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

  const renderCircleAction = ({
    icon,
    iconColor,
    active = false,
    accessibilityLabel,
    onPress,
    size = 18,
  }: {
    icon: string;
    iconColor: string;
    active?: boolean;
    accessibilityLabel: string;
    onPress: () => void;
    size?: number;
  }) => (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      {isIos ? (
        <LiquidGlassView
          variant="regular"
          interactive
          borderRadius={18}
          tintColor={active ? 'rgba(255,111,145,0.28)' : undefined}
          style={styles.iosCircleBtn}
        >
          <MaterialCommunityIcons name={icon as any} size={size} color={iconColor} />
        </LiquidGlassView>
      ) : (
        <View style={[styles.iconBtn, active && styles.iconBtnActive]}>
          <MaterialCommunityIcons name={icon as any} size={size} color={iconColor} />
        </View>
      )}
    </TouchableOpacity>
  );

  const headerRow = (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        <TouchableOpacity
          style={styles.hostWrap}
          disabled={!pocket?.onHostPress}
          onPress={pocket?.onHostPress}
          activeOpacity={0.82}
        >
          {isIos ? (
            <LiquidGlassView
              variant="regular"
              interactive={Boolean(pocket?.onHostPress)}
              borderRadius={18}
              style={styles.iosHostPill}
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
              <Text style={[styles.headerTitle, { color: adaptiveFg }]} numberOfLines={1}>
                {pocket?.name || meta.title || t('实时互动')}
              </Text>
            </LiquidGlassView>
          ) : (
            <View style={styles.hostCluster}>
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
            </View>
          )}
        </TouchableOpacity>
        {pocket?.announcement && pocket?.onAnnouncementPress ? (
          <TouchableOpacity
            onPress={pocket.onAnnouncementPress}
            activeOpacity={0.82}
            accessibilityLabel={t('公告')}
          >
            {isIos ? (
              <LiquidGlassView variant="regular" interactive borderRadius={18} style={styles.iosMetaPill}>
                <MaterialCommunityIcons name="bullhorn" size={14} color={adaptiveFg} />
                <Text style={[styles.iosMetaText, { color: adaptiveFg }]} numberOfLines={1}>
                  {t('公告')}
                </Text>
              </LiquidGlassView>
            ) : (
              <View style={styles.announcePill}>
                <MaterialCommunityIcons name="bullhorn" size={13} color="#fff" />
                <Text style={styles.audienceText} numberOfLines={1}>
                  {t('公告')}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        ) : null}
        {pocket?.audience ? (
          <TouchableOpacity
            disabled={!pocket.onRankPress}
            onPress={pocket.onRankPress}
            activeOpacity={0.82}
            accessibilityLabel={t('贡献榜')}
          >
            {isIos ? (
              <LiquidGlassView
                variant="regular"
                interactive={Boolean(pocket.onRankPress)}
                borderRadius={18}
                style={styles.iosMetaPill}
              >
                <MaterialCommunityIcons name="account-group-outline" size={14} color={adaptiveFg} />
                <Text style={[styles.iosMetaText, { color: adaptiveFg }]} numberOfLines={1}>
                  {pocket.audience}
                </Text>
              </LiquidGlassView>
            ) : (
              <View style={styles.audiencePill}>
                <MaterialCommunityIcons
                  name="account-group-outline"
                  size={13}
                  color="rgba(255,255,255,0.8)"
                />
                <Text style={styles.audienceText} numberOfLines={1}>
                  {pocket.audience}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.headerActions}>
        <TouchableOpacity
          onPress={toggleTabletopFill}
          activeOpacity={0.82}
          accessibilityLabel={tabletopFill ? t('撑满画面') : t('保持原比例')}
        >
          {isIos ? (
            <LiquidGlassView
              variant="regular"
              interactive
              borderRadius={18}
              tintColor={tabletopFill ? 'rgba(255,111,145,0.28)' : undefined}
              style={styles.iosAspectPill}
            >
              <MaterialCommunityIcons
                name={tabletopFill ? 'arrow-collapse' : 'arrow-expand'}
                size={14}
                color={tabletopFill ? TINT : adaptiveFg}
              />
              <Text
                style={[
                  styles.iosAspectText,
                  { color: tabletopFill ? TINT : adaptiveFg },
                ]}
              >
                {tabletopFill ? t('撑满画面') : t('保持原比例')}
              </Text>
            </LiquidGlassView>
          ) : (
            <View style={[styles.aspectChip, tabletopFill && styles.iconBtnActive]}>
              <MaterialCommunityIcons
                name={tabletopFill ? 'arrow-collapse' : 'arrow-expand'}
                size={14}
                color={tabletopFill ? TINT : 'rgba(255,255,255,0.85)'}
              />
              <Text style={[styles.aspectChipText, tabletopFill && styles.aspectChipTextActive]}>
                {tabletopFill ? t('撑满画面') : t('保持原比例')}
              </Text>
            </View>
          )}
        </TouchableOpacity>
        {renderCircleAction({
          icon: playing ? 'pause' : 'play',
          iconColor: adaptiveFg,
          accessibilityLabel: playing ? t('暂停') : t('播放'),
          onPress: togglePlay,
        })}
        {pocket
          ? renderCircleAction({
              icon: danmakuOn ? 'comment-text-multiple' : 'comment-off-outline',
              iconColor: danmakuOn ? TINT : isIos ? adaptiveFg : 'rgba(255,255,255,0.75)',
              active: danmakuOn,
              accessibilityLabel: danmakuOn ? t('屏蔽弹幕') : t('显示弹幕'),
              onPress: toggleDanmaku,
              size: 17,
            })
          : null}
        {giftAction && !reserveInputSpace
          ? renderCircleAction({
              icon: 'gift-outline',
              iconColor: TINT,
              accessibilityLabel: t('礼物'),
              onPress: giftAction.onPress,
            })
          : null}
        {pipAction
          ? renderCircleAction({
              icon: 'picture-in-picture-bottom-right-outline',
              iconColor: isIos ? adaptiveFg : 'rgba(255,255,255,0.88)',
              accessibilityLabel: t('小窗'),
              onPress: pipAction.onPress,
              size: 17,
            })
          : null}
        {renderCircleAction({
          icon: 'dots-horizontal',
          iconColor: isIos ? adaptiveFg : 'rgba(255,255,255,0.9)',
          accessibilityLabel: t('更多'),
          onPress: openTabletopMore,
        })}
        {renderCircleAction({
          icon: 'close',
          iconColor: adaptiveFg,
          accessibilityLabel: t('关闭'),
          onPress: handleClose,
        })}
      </View>
    </View>
  );

  const deckBottomPad = reserveInputSpace
    ? Math.max(14, insets.bottom + 8) + 56
    : kbHeight > 0
      ? kbHeight + 8
      : Math.max(14, insets.bottom + 8);

  return (
    <View
      style={[
        styles.deck,
        {
          paddingLeft: Math.max(16, insets.left + 12),
          paddingRight: Math.max(16, insets.right + 12),
          paddingBottom: deckBottomPad,
        },
      ]}
    >
      {isIos ? <LiquidGlassContainer spacing={8}>{headerRow}</LiquidGlassContainer> : headerRow}

      {pocket ? (
        isIos ? (
          <LiquidGlassView
            variant="clear"
            interactive={false}
            borderRadius={20}
            style={styles.iosChatGlass}
          >
            <Pressable
              style={styles.iosChatInner}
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
                    color="rgba(255,255,255,0.42)"
                  />
                  <Text style={styles.emptyChatText}>{t('暂无弹幕')}</Text>
                </View>
              )}
            </Pressable>
          </LiquidGlassView>
        ) : (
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
        )
      ) : (
        <View style={styles.vodPad}>
          {!isLive ? (
            <TouchableOpacity
              onPress={() => setSeekTarget(Math.max(0, position - 10))}
              activeOpacity={0.82}
            >
              {isIos ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={26}
                  style={styles.iosScrubBtn}
                >
                  <MaterialCommunityIcons name="rewind-10" size={26} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <View style={styles.scrubBtn}>
                  <MaterialCommunityIcons name="rewind-10" size={26} color="#fff" />
                </View>
              )}
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={togglePlay}
            activeOpacity={0.85}
            accessibilityLabel={playing ? t('暂停') : t('播放')}
          >
            {isIos ? (
              <LiquidGlassView
                variant="regular"
                interactive
                borderRadius={34}
                style={styles.iosBigPlayBtn}
              >
                <MaterialCommunityIcons
                  name={playing ? 'pause' : 'play'}
                  size={34}
                  color={adaptiveFg}
                  style={!playing ? { marginLeft: 4 } : undefined}
                />
              </LiquidGlassView>
            ) : (
              <View style={styles.bigPlayBtn}>
                <MaterialCommunityIcons
                  name={playing ? 'pause' : 'play'}
                  size={34}
                  color="#14151a"
                  style={!playing ? { marginLeft: 4 } : undefined}
                />
              </View>
            )}
          </TouchableOpacity>
          {!isLive ? (
            <TouchableOpacity
              onPress={() =>
                setSeekTarget(duration > 0 ? Math.min(duration, position + 10) : position + 10)
              }
              activeOpacity={0.82}
            >
              {isIos ? (
                <LiquidGlassView
                  variant="regular"
                  interactive
                  borderRadius={26}
                  style={styles.iosScrubBtn}
                >
                  <MaterialCommunityIcons name="fast-forward-10" size={26} color={adaptiveFg} />
                </LiquidGlassView>
              ) : (
                <View style={styles.scrubBtn}>
                  <MaterialCommunityIcons name="fast-forward-10" size={26} color="#fff" />
                </View>
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      )}

      {!reserveInputSpace && barrageInput ? <View style={styles.inputRow}>{barrageInput}</View> : null}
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
  hostWrap: {
    flexShrink: 1,
    minWidth: 0,
  },
  iosHostPill: {
    height: 36,
    borderRadius: 18,
    paddingLeft: 6,
    paddingRight: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    overflow: 'visible',
  },
  iosMetaPill: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    overflow: 'visible',
  },
  iosMetaText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  iosAspectPill: {
    height: 36,
    borderRadius: 18,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    overflow: 'visible',
  },
  iosAspectText: {
    fontSize: 12,
    fontFamily: fontFamily.system,
    fontWeight: '700',
  },
  iosCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosChatGlass: {
    flex: 1,
    minHeight: 0,
    borderRadius: 20,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    overflow: 'hidden',
  },
  iosChatInner: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  iosScrubBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iosBigPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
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
