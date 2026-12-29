#import <ImageIO/ImageIO.h>
#import <UIKit/UIKit.h>
#import <math.h>
#import <objc/runtime.h>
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

@interface RCT_EXTERN_MODULE(NativeWasmSigner, NSObject)
RCT_EXTERN_METHOD(generatePa:(NSString *)wasmBase64
                  glueSource:(NSString *)glueSource
                  expectedSha256:(NSString *)expectedSha256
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
RCT_EXTERN_METHOD(getCachedMusicSnapshot:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(precacheTracks:(NSString *)urlsJson
                  headersJson:(NSString *)headersJson
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(removeCachedTrack:(NSString *)url
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(setMusicCacheLimitMb:(NSInteger)mb)
RCT_EXTERN_METHOD(setR2MusicHeaders:(NSString *)userAgent referer:(NSString *)referer)
RCT_EXTERN_METHOD(clearMusicCache:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(consumePendingOpenFullScreen:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(RadioServiceModule, RCTEventEmitter)
RCT_EXTERN_METHOD(setFavoriteState:(BOOL)active)
RCT_EXTERN_METHOD(setPlaybackMeta:(double)rate
                  isLive:(BOOL)isLive)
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
RCT_EXTERN_METHOD(getHistoryMessages:(NSString *)serverId
                  channelId:(NSString *)channelId
                  beginTime:(double)beginTime
                  endTime:(double)endTime
                  excludeMsgId:(NSString * _Nullable)excludeMsgId
                  limit:(NSInteger)limit
                  reverse:(BOOL)reverse
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(getRTCChannelOnlineMembers:(NSString *)serverId
                  channelId:(NSString *)channelId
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
RCT_EXTERN_METHOD(connectChannel:(NSString *)channelKey
                  appKey:(NSString *)appKey
                  account:(NSString *)account
                  token:(NSString *)token
                  roomId:(NSString *)roomId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(connectChannelAuto:(NSString *)channelKey
                  appKey:(NSString *)appKey
                  account:(NSString *)account
                  token:(NSString *)token
                  roomId:(NSString *)roomId
                  autoReconnect:(BOOL)autoReconnect
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(fetchChannelHistory:(NSString *)channelKey
                  limit:(NSInteger)limit
                  anchorTime:(double)anchorTime
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(switchChannelRoom:(NSString *)channelKey
                  appKey:(NSString *)appKey
                  account:(NSString *)account
                  token:(NSString *)token
                  nextRoomId:(NSString *)nextRoomId
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(send:(NSString *)text
                  customJson:(NSString *)customJson
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(disconnect)
RCT_EXTERN_METHOD(disconnectChannel:(NSString *)channelKey)
RCT_EXTERN_METHOD(status:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(channelStatus:(NSString *)channelKey
                  resolver:(RCTPromiseResolveBlock)resolve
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

@interface RCT_EXTERN_MODULE(NativeLiquidMenuTriggerManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(menuTitle, NSString)
RCT_EXPORT_VIEW_PROPERTY(items, NSArray)
RCT_EXPORT_VIEW_PROPERTY(theme, NSString)
RCT_EXPORT_VIEW_PROPERTY(disabled, BOOL)
RCT_EXPORT_VIEW_PROPERTY(nativeGlass, BOOL)
RCT_EXPORT_VIEW_PROPERTY(glassCornerRadius, CGFloat)
RCT_EXPORT_VIEW_PROPERTY(glassTintColor, UIColor)
RCT_EXPORT_VIEW_PROPERTY(onSelectItem, RCTDirectEventBlock)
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
RCT_EXTERN_METHOD(setForegroundContext:(BOOL)inForeground
                  routeName:(NSString *)routeName
                  memberId:(NSString *)memberId
                  serverId:(NSString *)serverId)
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
RCT_EXTERN_METHOD(prepareClip:(NSString *)sourceUri
                  startMs:(double)startMs
                  endMs:(double)endMs
                  displayName:(NSString *)displayName
                  headers:(NSDictionary * _Nullable)headers
                  audioOnly:(BOOL)audioOnly
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(trimMp4:(NSString *)sourceUri
                  startMs:(double)startMs
                  endMs:(double)endMs
                  displayName:(NSString *)displayName
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancelClip)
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
RCT_EXTERN_METHOD(generateVideoThumbnail:(NSString *)videoUri
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(extractVideoThumbnail:(NSString *)videoUrl
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(LocalAsr, RCTEventEmitter)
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
RCT_EXTERN_METHOD(clearPartialDownload:(NSString *)modelId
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

@interface RCT_EXTERN_MODULE(HlsDownloader, RCTEventEmitter)
RCT_EXTERN_METHOD(downloadToMp4:(NSString *)taskId
                  m3u8Url:(NSString *)m3u8Url
                  outputUri:(NSString *)outputUri
                  headers:(NSDictionary *)headers
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancelDownload:(NSString *)taskId)
RCT_EXTERN_METHOD(pauseDownload:(NSString *)taskId)
RCT_EXTERN_METHOD(cleanupTask:(NSString *)taskId)
@end

@interface RCT_EXTERN_REMAP_MODULE(YayaAirPlayPickerView, YayaAirPlayPickerViewManager, RCTViewManager)
RCT_EXPORT_VIEW_PROPERTY(tintColorHex, NSString)
RCT_EXPORT_VIEW_PROPERTY(activeTintColorHex, NSString)
RCT_EXPORT_VIEW_PROPERTY(prioritizesVideoDevices, BOOL)
@end

@interface RCT_EXTERN_MODULE(YayaPlayerControl, NSObject)
RCT_EXTERN_METHOD(getBrightness:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(setBrightness:(double)value)
RCT_EXTERN_METHOD(getSystemVolume:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(setSystemVolume:(double)value)
RCT_EXTERN_METHOD(setKeepScreenAwake:(BOOL)enabled)
@end

@interface RCT_EXTERN_MODULE(YayaHaptics, NSObject)
RCT_EXTERN_METHOD(impact:(NSString *)style)
RCT_EXTERN_METHOD(selection)
RCT_EXTERN_METHOD(notification:(NSString *)kind)
RCT_EXTERN_METHOD(getRuntimeEnv:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(YayaSafari, NSObject)
RCT_EXTERN_METHOD(openUrl:(NSString *)urlString
                  tintColorHex:(NSString *)tintColorHex
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(OnMicRecorder, RCTEventEmitter)
RCT_EXTERN_METHOD(startRecording:(NSDictionary *)params
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(stopRecording:(NSString *)reason
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(updateStreamUrl:(NSString *)sid
                  newUrl:(NSString *)newUrl)
RCT_EXTERN_METHOD(getState:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(recoverOrphanedRecordings:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

@interface RCT_EXTERN_MODULE(PocketGiftEffect, NSObject)
RCT_EXTERN_METHOD(playEffect:(NSDictionary *)options
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(clearQueue:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
@end

// MARK: - RCTAnimatedImage thread-safety & iOS 26/27 CGImageGetImageSource crash fix
//
// Prebuilt React.framework's -[RCTAnimatedImage animatedImageFrameAtIndex:] accesses a shared
// CGImageSourceRef without locking and returns a lazy ImageIO-backed CGImageRef with an
// uninitialized _scale (0.0). Under concurrent prefetching (e.g. repeated GIF avatars/badges
// in live barrage) or memory warnings, UIImage's -[_UIImageCGImageContent initWithCGImage:scale:]
// calls CGImageGetImageSource -> CFDataGetBytes -> _platform_memmove(0x0) and crashes with
// EXC_BAD_ACCESS. Serializing access per instance and materializing frames into a detached RGBA
// bitmap eliminates both the data race and the ImageIO CFData dereference.

static UIImage *(*sOrigAnimatedImageFrameAtIndex)(id, SEL, NSUInteger) = NULL;
static void (*sOrigAnimatedImageMemoryWarning)(id, SEL, NSNotification *) = NULL;
static ptrdiff_t sAnimatedImageSourceOffset = -1;

static UIImage *yaya_safeAnimatedImageFrameAtIndex(UIImage *self, SEL _cmd, NSUInteger index) {
  @autoreleasepool {
    @synchronized(self) {
      if (sAnimatedImageSourceOffset < 0) {
        return sOrigAnimatedImageFrameAtIndex ? sOrigAnimatedImageFrameAtIndex(self, _cmd, index) : nil;
      }

      SEL countSel = NSSelectorFromString(@"animatedImageFrameCount");
      if ([self respondsToSelector:countSel]) {
        NSUInteger (*countFn)(id, SEL) = (NSUInteger (*)(id, SEL))[self methodForSelector:countSel];
        NSUInteger frameCount = countFn(self, countSel);
        if (index >= frameCount) {
          return nil;
        }
      }

      CGImageSourceRef imageSource =
          *(CGImageSourceRef *)((const uint8_t *)(__bridge const void *)self + sAnimatedImageSourceOffset);
      if (imageSource == NULL) {
        return nil;
      }

      NSDictionary *options = @{
        (__bridge id)kCGImageSourceShouldCache : @NO,
        (__bridge id)kCGImageSourceShouldCacheImmediately : @NO,
      };
      CGImageRef rawImage =
          CGImageSourceCreateImageAtIndex(imageSource, index, (__bridge CFDictionaryRef)options);
      if (rawImage == NULL) {
        return nil;
      }

      size_t width = CGImageGetWidth(rawImage);
      size_t height = CGImageGetHeight(rawImage);
      if (width == 0 || height == 0) {
        CGImageRelease(rawImage);
        return nil;
      }

      // Guard against huge animated frames causing OOM during bitmap materialization.
      const size_t maxDim = 1536;
      size_t outW = width;
      size_t outH = height;
      if (outW > maxDim || outH > maxDim) {
        double ratio = (double)maxDim / (double)(outW > outH ? outW : outH);
        outW = (size_t)fmax(1.0, floor((double)outW * ratio));
        outH = (size_t)fmax(1.0, floor((double)outH * ratio));
      }

      CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
      CGBitmapInfo bitmapInfo =
          kCGBitmapByteOrder32Host | (CGBitmapInfo)kCGImageAlphaPremultipliedFirst;
      CGContextRef ctx = CGBitmapContextCreate(NULL, outW, outH, 8, 0, colorSpace, bitmapInfo);
      CGColorSpaceRelease(colorSpace);

      CGImageRef detachedImage = NULL;
      if (ctx != NULL) {
        CGContextSetInterpolationQuality(ctx, kCGInterpolationMedium);
        CGContextDrawImage(ctx, CGRectMake(0, 0, (CGFloat)outW, (CGFloat)outH), rawImage);
        detachedImage = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
      }
      CGImageRelease(rawImage);

      if (detachedImage == NULL) {
        return nil;
      }

      CGFloat safeScale = self.scale > 0.0 ? self.scale : 1.0;
      UIImage *image =
          [[UIImage alloc] initWithCGImage:detachedImage scale:safeScale orientation:UIImageOrientationUp];
      CGImageRelease(detachedImage);
      return image;
    }
  }
}

static void yaya_safeAnimatedImageMemoryWarning(id self, SEL _cmd, NSNotification *notification) {
  @synchronized(self) {
    if (sOrigAnimatedImageMemoryWarning) {
      sOrigAnimatedImageMemoryWarning(self, _cmd, notification);
    }
  }
}

@interface YayaRCTAnimatedImageSafetyPatch : NSObject
@end

@implementation YayaRCTAnimatedImageSafetyPatch

+ (void)load {
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    Class cls = NSClassFromString(@"RCTAnimatedImage");
    if (!cls) {
      return;
    }
    Ivar ivar = class_getInstanceVariable(cls, "_imageSource");
    if (ivar != NULL) {
      sAnimatedImageSourceOffset = ivar_getOffset(ivar);
    }
    SEL frameSel = NSSelectorFromString(@"animatedImageFrameAtIndex:");
    Method frameMethod = class_getInstanceMethod(cls, frameSel);
    if (frameMethod != NULL) {
      sOrigAnimatedImageFrameAtIndex =
          (UIImage *(*)(id, SEL, NSUInteger))method_setImplementation(
              frameMethod, (IMP)yaya_safeAnimatedImageFrameAtIndex);
    }
    SEL memWarnSel = NSSelectorFromString(@"didReceiveMemoryWarning:");
    Method memWarnMethod = class_getInstanceMethod(cls, memWarnSel);
    if (memWarnMethod != NULL) {
      sOrigAnimatedImageMemoryWarning =
          (void (*)(id, SEL, NSNotification *))method_setImplementation(
              memWarnMethod, (IMP)yaya_safeAnimatedImageMemoryWarning);
    }
  });
}

@end
