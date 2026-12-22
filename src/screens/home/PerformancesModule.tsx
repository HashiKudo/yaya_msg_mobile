import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { NetworkImage } from '../../components/NetworkImage';
import { GlassSurface } from '../../components/GlassSurface';
import { LiquidGlassBadge } from '../../components/LiquidGlassBadge';
import { Button } from '../../components/Button';
import { FadeInView, ScalePressable } from '../../components/Motion';
import { SectionTitle } from '../../components/SectionTitle';
import { usePalette, radii } from '../../theme';
import { useI18n } from '../../i18n';
import type { BilibiliLiveRoom } from '../../types';
import { styles } from './styles';

export type PerformanceRoomItem = BilibiliLiveRoom & {
  openLiveId?: string;
  initialSource?: 'bilibili' | 'pocket';
  openLiveTitle?: string;
  openLiveCover?: string;
};

export interface PerformancesModuleProps {
  gongyanOk: boolean;
  gongyanError: string;
  liveRooms: PerformanceRoomItem[];
  gongyanInfo: Record<string, { title: string; cover: string }>;
  compact?: boolean;
  onRetry: () => void;
  onPressAll: () => void;
  onPressRoom: (room: PerformanceRoomItem) => void;
}

export default React.memo(function PerformancesModule({
  gongyanOk,
  gongyanError,
  liveRooms,
  gongyanInfo,
  compact = false,
  onRetry,
  onPressAll,
  onPressRoom,
}: PerformancesModuleProps) {
  const { t } = useI18n();
  const palette = usePalette();

  return (
    <View style={[styles.sectionOuter, compact && styles.sectionOuterCompact]}>
      <SectionTitle
        icon="calendar-star"
        title={t('公演直播')}
        compact={compact}
        actionLabel={t('全部')}
        onAction={onPressAll}
      />
      {!gongyanOk && !gongyanError ? null : gongyanError && !gongyanOk ? (
        Platform.OS === 'ios' ? (
          <View
            style={[
              styles.liveStateCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.hairline,
              },
            ]}
          >
            <MaterialCommunityIcons name="wifi-off" size={20} color={palette.labelTertiary} />
            <Text
              style={[styles.liveStateText, { color: palette.labelSecondary }]}
              numberOfLines={2}
            >
              {t('公演直播加载失败')}
            </Text>
            <Button title={t('重试')} variant="tinted" size="sm" onPress={onRetry} />
          </View>
        ) : (
          <FadeInView delay={0} duration={300}>
            <GlassSurface
              radius={20}
              role="card"
              frostedOnly
              style={[
                styles.liveStateCard,
                { backgroundColor: 'transparent', borderColor: palette.innerStroke },
              ]}
            >
              <MaterialCommunityIcons name="wifi-off" size={20} color={palette.labelTertiary} />
              <Text
                style={[styles.liveStateText, { color: palette.labelSecondary }]}
                numberOfLines={2}
              >
                {t('公演直播加载失败')}
              </Text>
              <Button title={t('重试')} variant="tinted" size="sm" onPress={onRetry} />
            </GlassSurface>
          </FadeInView>
        )
      ) : liveRooms.length === 0 ? (
        Platform.OS === 'ios' ? (
          <View
            style={[
              styles.liveStateCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.hairline,
              },
            ]}
          >
            <MaterialCommunityIcons name="broadcast-off" size={20} color={palette.labelTertiary} />
            <Text style={[styles.liveStateText, { color: palette.labelSecondary }]}>
              {t('此时段暂无公演直播')}
            </Text>
          </View>
        ) : (
          <FadeInView delay={0} duration={320}>
            <GlassSurface
              radius={20}
              role="card"
              frostedOnly
              style={[
                styles.liveStateCard,
                { backgroundColor: 'transparent', borderColor: palette.innerStroke },
              ]}
            >
              <MaterialCommunityIcons name="broadcast-off" size={20} color={palette.labelTertiary} />
              <Text style={[styles.liveStateText, { color: palette.labelSecondary }]}>
                {t('此时段暂无公演直播')}
              </Text>
            </GlassSurface>
          </FadeInView>
        )
      ) : Platform.OS === 'ios' ? (
        <View style={{ paddingTop: 4 }}>
          {liveRooms.map((room) => (
            <Pressable
              key={room.roomId}
              onPress={() => onPressRoom(room)}
              style={({ pressed }) => ({
                marginBottom: 12,
                position: 'relative',
                opacity: pressed ? 0.82 : 1,
              })}
            >
              <View
                style={[
                  styles.liveRow,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.hairline,
                  },
                ]}
              >
                <View style={[styles.liveRowThumb, { backgroundColor: palette.tintSoft }]}>
                  {gongyanInfo[room.roomId]?.cover ? (
                    <NetworkImage
                      source={{ uri: gongyanInfo[room.roomId].cover }}
                      style={styles.liveRowThumb}
                      resizeMode="cover"
                    />
                  ) : (
                    <MaterialCommunityIcons
                      name="television-classic"
                      color={palette.tint}
                      size={22}
                    />
                  )}
                </View>
                <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                  <Text style={[styles.liveRowTitle, { color: palette.label }]} numberOfLines={1}>
                    {gongyanInfo[room.roomId]?.title ||
                      room.name ||
                      t('房间号：{id}', { id: room.roomId })}
                  </Text>
                  {room.name ? (
                    <Text
                      style={[
                        styles.liveRowNick,
                        { color: palette.labelSecondary, marginTop: 4 },
                      ]}
                      numberOfLines={1}
                    >
                      {room.name}
                    </Text>
                  ) : null}
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  color={palette.labelSecondary}
                  size={18}
                />
              </View>
              <View pointerEvents="none" style={styles.gongyanLiveBadgeCorner}>
                <LiquidGlassBadge label={t('直播中')} live size="xs" tone="clear" />
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <FadeInView delay={0} duration={320}>
          {liveRooms.map((room) => (
            <ScalePressable
              key={room.roomId}
              onPress={() => onPressRoom(room)}
              pressedScale={0.97}
              style={{ marginBottom: 8 }}
            >
              <GlassSurface
                radius={radii.lg}
                role="card"
                frostedOnly
                style={[
                  styles.liveRow,
                  {
                    backgroundColor: 'transparent',
                    borderColor: palette.innerStroke,
                    borderWidth: StyleSheet.hairlineWidth,
                  },
                ]}
              >
                <View style={[styles.liveRowThumb, { backgroundColor: palette.tintSoft }]}>
                  {gongyanInfo[room.roomId]?.cover ? (
                    <NetworkImage
                      source={{ uri: gongyanInfo[room.roomId].cover }}
                      style={styles.liveRowThumb}
                      resizeMode="cover"
                      thumbnail={180}
                    />
                  ) : (
                    <MaterialCommunityIcons
                      name="television-classic"
                      color={palette.tint}
                      size={22}
                    />
                  )}
                </View>
                <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                  <Text style={[styles.liveRowTitle, { color: palette.label }]} numberOfLines={1}>
                    {gongyanInfo[room.roomId]?.title ||
                      room.name ||
                      t('房间号：{id}', { id: room.roomId })}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                    <View style={[styles.gongyanDotWrap, { backgroundColor: palette.successSoft }]}>
                      <View style={[styles.gongyanDot, { backgroundColor: palette.success }]} />
                    </View>
                    <Text
                      style={[
                        styles.liveRowNick,
                        { color: palette.success, marginTop: 0, marginLeft: 5 },
                      ]}
                    >
                      {t('直播中')}
                    </Text>
                    {room.name ? (
                      <Text
                        style={[
                          styles.liveRowNick,
                          {
                            color: palette.labelTertiary,
                            marginTop: 0,
                            marginLeft: 8,
                            flexShrink: 1,
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {room.name}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <MaterialCommunityIcons
                  name="chevron-right"
                  color={palette.labelTertiary}
                  size={18}
                />
              </GlassSurface>
            </ScalePressable>
          ))}
        </FadeInView>
      )}
    </View>
  );
});
