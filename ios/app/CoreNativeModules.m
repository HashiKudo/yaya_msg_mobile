#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <React/RCTViewManager.h>

@interface RCT_EXTERN_MODULE(SecureVault, NSObject)
RCT_EXTERN_METHOD(encrypt:(NSString *)plain
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(decrypt:(NSString *)payload
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(MediaProbe, NSObject)
RCT_EXTERN_METHOD(getDurationSeconds:(NSString *)url
                  headers:(NSDictionary *)headers
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(BiliLoginModule, NSObject)
RCT_EXTERN_METHOD(fetchTicket:(NSString *)ticketUrl
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(PublicDownloads, NSObject)
RCT_EXTERN_METHOD(saveToDownloads:(NSString *)sourceUri
                  filename:(NSString *)filename
                  mimeType:(NSString *)mimeType
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(deletePublicDownload:(NSString *)uri
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(openPublicDownload:(NSString *)uri
                  mimeType:(NSString *)mimeType
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(RadioExoModule, RCTEventEmitter)
RCT_EXTERN_METHOD(playQueue:(NSString *)queueJson
                  index:(NSInteger)index
                  positionSec:(double)positionSec
                  playing:(BOOL)playing
                  headersJson:(NSString *)headersJson
                  volume:(double)volume
                  repeat:(NSInteger)repeat
                  speed:(double)speed)
RCT_EXTERN_METHOD(control:(NSString *)cmd value:(double)value)
RCT_EXTERN_METHOD(getPlaybackSnapshot:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(setSkipHints:(NSString *)nextJson prevJson:(NSString *)prevJson)
RCT_EXTERN_METHOD(updateArt:(NSString *)trackId artPath:(NSString *)artPath)
RCT_EXTERN_METHOD(getMusicCacheStats:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(setMusicCacheLimitMb:(NSInteger)mb)
RCT_EXTERN_METHOD(clearMusicCache:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(consumePendingOpenFullScreen:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(RadioServiceModule, RCTEventEmitter)
RCT_EXTERN_METHOD(setFavoriteState:(BOOL)active)
RCT_EXTERN_METHOD(syncPosition:(double)position)
RCT_EXTERN_METHOD(updateMedia:(NSString *)title
                  cover:(NSString *)cover
                  isPlaying:(BOOL)isPlaying
                  position:(double)position
                  duration:(double)duration)
RCT_EXTERN_METHOD(updateMediaEx:(NSString *)title
                  cover:(NSString *)cover
                  artist:(NSString *)artist
                  album:(NSString *)album
                  isPlaying:(BOOL)isPlaying
                  position:(double)position
                  duration:(double)duration)
RCT_EXTERN_METHOD(updateLyric:(NSString *)text)
RCT_EXTERN_METHOD(begin:(NSString *)title)
RCT_EXTERN_METHOD(end)
@end

@interface RCT_EXTERN_MODULE(PocketNimQChat, RCTEventEmitter)
RCT_EXTERN_METHOD(connect:(NSString *)appKey
                  account:(NSString *)account
                  token:(NSString *)token
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(subscribe:(NSString *)serverId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(subscribeBatch:(NSArray *)serverIds
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(send:(NSString *)serverId
                  channelId:(NSString *)channelId
                  text:(NSString *)text
                  extJson:(NSString *)extJson
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(sendCustom:(NSString *)serverId
                  channelId:(NSString *)channelId
                  attachment:(NSString *)attachment
                  extJson:(NSString *)extJson
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(status:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(disconnect)
@end

@interface RCT_EXTERN_MODULE(PocketNimChatroom, RCTEventEmitter)
RCT_EXTERN_METHOD(connect:(NSString *)appKey
                  account:(NSString *)account
                  token:(NSString *)token
                  roomId:(NSString *)roomId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(send:(NSString *)text
                  customJson:(NSString *)customJson
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(disconnect)
RCT_EXTERN_METHOD(status:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(NativeDatePicker, NSObject)
RCT_EXTERN_METHOD(open:(NSString * _Nullable)initialYmd
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(NativeTabBar, RCTEventEmitter)
RCT_EXTERN_METHOD(configure:(NSArray *)items
                  activeKey:(NSString *)activeKey
                  hidden:(BOOL)hidden
                  tintColor:(NSString * _Nullable)tintColor
                  theme:(NSString * _Nullable)theme)
RCT_EXTERN_METHOD(hide)
@end

@interface RCT_EXTERN_MODULE(NativeSegmentedControlManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(values, NSArray)
RCT_EXPORT_VIEW_PROPERTY(selectedIndex, NSInteger)
RCT_EXPORT_VIEW_PROPERTY(tintColorHex, NSString)
RCT_EXPORT_VIEW_PROPERTY(theme, NSString)
RCT_EXPORT_VIEW_PROPERTY(fontSize, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(apportionWidths, BOOL)
RCT_EXPORT_VIEW_PROPERTY(onSegmentChange, RCTDirectEventBlock)
@end

@interface RCT_EXTERN_MODULE(NativeSheetDetentManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(detentHeight, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(theme, NSString)
RCT_EXPORT_VIEW_PROPERTY(grabberVisible, BOOL)
@end

@interface RCT_EXTERN_MODULE(NativeVoicePlayer, RCTEventEmitter)
RCT_EXTERN_METHOD(play:(NSString *)urlString
                  headers:(NSDictionary * _Nullable)headers
                  seekSeconds:(double)seekSeconds
                  rate:(double)rate)
RCT_EXTERN_METHOD(pause)
RCT_EXTERN_METHOD(resume)
RCT_EXTERN_METHOD(seek:(double)seconds)
RCT_EXTERN_METHOD(setRate:(double)rate)
RCT_EXTERN_METHOD(stop)
@end

@interface RCT_EXTERN_MODULE(NativeLiveAudio, RCTEventEmitter)
RCT_EXTERN_METHOD(play:(NSInteger)sessionId
                  url:(NSString *)url
                  muted:(BOOL)muted)
RCT_EXTERN_METHOD(setPaused:(NSInteger)sessionId
                  paused:(BOOL)paused)
RCT_EXTERN_METHOD(setMuted:(NSInteger)sessionId
                  muted:(BOOL)muted)
RCT_EXTERN_METHOD(stop:(NSInteger)sessionId)
@end

@interface RCT_EXTERN_MODULE(CalendarExport, NSObject)
RCT_EXTERN_METHOD(insertEvent:(NSString *)title
                  startMs:(double)startMs
                  endMs:(double)endMs
                  location:(NSString *)location
                  description:(NSString *)description
                  allDay:(BOOL)allDay
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(LocalReminder, NSObject)
RCT_EXTERN_METHOD(scheduleReminder:(NSString *)id
                  triggerAtMs:(double)triggerAtMs
                  title:(NSString *)title
                  body:(NSString *)body
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancelReminder:(NSString *)id
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancelAllReminders:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(MediaTrim, NSObject)
RCT_EXTERN_METHOD(trimMp4:(NSString *)sourceUri
                  startMs:(double)startMs
                  endMs:(double)endMs
                  displayName:(NSString *)displayName
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(VideoSnapshot, NSObject)
RCT_EXTERN_METHOD(captureVideoFrame:(nonnull NSNumber *)viewTag
                  filenameHint:(NSString *)filenameHint
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(captureViewBitmap:(nonnull NSNumber *)viewTag
                  filenameHint:(NSString *)filenameHint
                  saveToGallery:(BOOL)saveToGallery
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(LocalAsr, NSObject)
RCT_EXTERN_METHOD(prepareAudioForCloud:(NSString *)audioUrl
                  headers:(NSDictionary * _Nullable)headers
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cleanupTempFile:(NSString *)filePath
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getDeviceAsrProfile:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getPluginStatus:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(downloadPlugin:(NSString *)modelId
                  url:(NSString *)url
                  expectedSha256:(NSString *)expectedSha256
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancelPluginDownload:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(uninstallPlugin:(NSString *)modelId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(transcribeLocal:(NSString *)modelId
                  engineType:(NSString *)engineType
                  audioUrl:(NSString *)audioUrl
                  headers:(NSDictionary * _Nullable)headers
                  options:(NSDictionary * _Nullable)options
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end
