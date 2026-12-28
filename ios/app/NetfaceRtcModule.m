#import <AVFoundation/AVFoundation.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>
#import <React/RCTViewManager.h>
#import <UIKit/UIKit.h>

#if __has_include(<ZegoExpressEngine/ZegoExpressEngine.h>)
#import <ZegoExpressEngine/ZegoExpressEngine.h>

@interface YayaNetfaceVideoRegistry : NSObject
+ (instancetype)shared;
- (void)setEngine:(nullable ZegoExpressEngine *)engine;
- (void)setPreviewWanted:(BOOL)wanted;
- (void)setPlayingStream:(NSString *)streamId wanted:(BOOL)wanted;
- (void)registerLocalView:(UIView *)view mode:(ZegoViewMode)mode;
- (void)unregisterLocalView:(UIView *)view;
- (void)registerRemoteView:(UIView *)view streamId:(NSString *)streamId mode:(ZegoViewMode)mode;
- (void)unregisterRemoteView:(UIView *)view streamId:(NSString *)streamId;
@end

@implementation YayaNetfaceVideoRegistry {
  __weak ZegoExpressEngine *_engine;
  __weak UIView *_localView;
  ZegoViewMode _localMode;
  BOOL _previewWanted;
  NSMutableDictionary<NSString *, UIView *> *_remoteViews;
  NSMutableDictionary<NSString *, NSNumber *> *_remoteModes;
  NSMutableSet<NSString *> *_playingStreams;
}

+ (instancetype)shared {
  static YayaNetfaceVideoRegistry *inst;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    inst = [[YayaNetfaceVideoRegistry alloc] init];
  });
  return inst;
}

- (instancetype)init {
  if (self = [super init]) {
    _localMode = ZegoViewModeAspectFit;
    _remoteViews = [NSMutableDictionary dictionary];
    _remoteModes = [NSMutableDictionary dictionary];
    _playingStreams = [NSMutableSet set];
  }
  return self;
}

- (void)setEngine:(nullable ZegoExpressEngine *)engine {
  _engine = engine;
  if (!engine) {
    _previewWanted = NO;
    [_playingStreams removeAllObjects];
    return;
  }
  [self syncLocal];
  for (NSString *sid in _playingStreams) {
    [self syncRemote:sid];
  }
}

- (void)setPreviewWanted:(BOOL)wanted {
  _previewWanted = wanted;
  [self syncLocal];
}

- (void)setPlayingStream:(NSString *)streamId wanted:(BOOL)wanted {
  if (streamId.length == 0) return;
  if (wanted) {
    [_playingStreams addObject:streamId];
    [self syncRemote:streamId];
  } else {
    [_playingStreams removeObject:streamId];
    [_engine stopPlayingStream:streamId];
  }
}

- (void)registerLocalView:(UIView *)view mode:(ZegoViewMode)mode {
  _localView = view;
  _localMode = mode;
  [self syncLocal];
}

- (void)unregisterLocalView:(UIView *)view {
  if (_localView == view) {
    _localView = nil;
    [_engine stopPreview];
  }
}

- (void)registerRemoteView:(UIView *)view streamId:(NSString *)streamId mode:(ZegoViewMode)mode {
  if (streamId.length == 0) return;
  _remoteViews[streamId] = view;
  _remoteModes[streamId] = @(mode);
  [self syncRemote:streamId];
}

- (void)unregisterRemoteView:(UIView *)view streamId:(NSString *)streamId {
  if (streamId.length == 0) return;
  if (_remoteViews[streamId] == view) {
    [_remoteViews removeObjectForKey:streamId];
    [_remoteModes removeObjectForKey:streamId];
  }
}

- (void)syncLocal {
  ZegoExpressEngine *eng = _engine;
  if (!eng) return;
  if (_previewWanted && _localView) {
    ZegoCanvas *canvas = [ZegoCanvas canvasWithView:_localView];
    canvas.viewMode = _localMode;
    [eng startPreview:canvas];
  } else if (!_previewWanted) {
    [eng stopPreview];
  }
}

- (void)syncRemote:(NSString *)streamId {
  ZegoExpressEngine *eng = _engine;
  if (!eng || ![_playingStreams containsObject:streamId]) return;
  UIView *view = _remoteViews[streamId];
  if (view) {
    ZegoCanvas *canvas = [ZegoCanvas canvasWithView:view];
    NSNumber *modeNum = _remoteModes[streamId];
    canvas.viewMode = modeNum ? (ZegoViewMode)modeNum.integerValue : ZegoViewModeAspectFit;
    [eng startPlayingStream:streamId canvas:canvas];
  } else {
    [eng startPlayingStream:streamId canvas:nil];
  }
}
@end

@interface NetfaceVideoView : UIView
@property (nonatomic, copy) NSString *streamRole;
@property (nonatomic, copy) NSString *streamId;
@property (nonatomic, copy) NSString *viewMode;
@property (nonatomic, assign) BOOL active;
@end

@implementation NetfaceVideoView {
  NSString *_registeredRole;
  NSString *_registeredStreamId;
}

- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    self.backgroundColor = [UIColor blackColor];
    _streamRole = @"remote";
    _streamId = @"";
    _viewMode = @"fit";
    _active = YES;
  }
  return self;
}

- (void)setStreamRole:(NSString *)streamRole {
  NSString *next = [streamRole isEqualToString:@"local"] ? @"local" : @"remote";
  if ([_streamRole isEqualToString:next]) return;
  _streamRole = [next copy];
  [self syncRegistration];
}

- (void)setStreamId:(NSString *)streamId {
  NSString *next = streamId ?: @"";
  if ([_streamId isEqualToString:next]) return;
  _streamId = [next copy];
  [self syncRegistration];
}

- (void)setViewMode:(NSString *)viewMode {
  NSString *next = [viewMode isEqualToString:@"fill"] ? @"fill" : @"fit";
  if ([_viewMode isEqualToString:next]) return;
  _viewMode = [next copy];
  [self syncRegistration];
}

- (void)setActive:(BOOL)active {
  if (_active == active) return;
  _active = active;
  [self syncRegistration];
}

- (void)didMoveToWindow {
  [super didMoveToWindow];
  if (self.window) {
    [self syncRegistration];
  } else {
    [self unregisterCurrent];
  }
}

- (void)unregisterCurrent {
  if (!_registeredRole) return;
  if ([_registeredRole isEqualToString:@"local"]) {
    [[YayaNetfaceVideoRegistry shared] unregisterLocalView:self];
  } else if (_registeredStreamId.length > 0) {
    [[YayaNetfaceVideoRegistry shared] unregisterRemoteView:self streamId:_registeredStreamId];
  }
  _registeredRole = nil;
  _registeredStreamId = nil;
}

- (void)syncRegistration {
  if (!_active || !self.window) {
    [self unregisterCurrent];
    return;
  }
  if (_registeredRole && (![_registeredRole isEqualToString:_streamRole] ||
      ([_streamRole isEqualToString:@"remote"] && ![_registeredStreamId isEqualToString:_streamId]))) {
    [self unregisterCurrent];
  }
  ZegoViewMode mode = [_viewMode isEqualToString:@"fill"] ? ZegoViewModeAspectFill : ZegoViewModeAspectFit;
  if ([_streamRole isEqualToString:@"local"]) {
    _registeredRole = @"local";
    _registeredStreamId = @"";
    [[YayaNetfaceVideoRegistry shared] registerLocalView:self mode:mode];
  } else if (_streamId.length > 0) {
    _registeredRole = @"remote";
    _registeredStreamId = [_streamId copy];
    [[YayaNetfaceVideoRegistry shared] registerRemoteView:self streamId:_streamId mode:mode];
  }
}
@end

@interface NetfaceVideoViewManager : RCTViewManager
@end

@implementation NetfaceVideoViewManager
RCT_EXPORT_MODULE(NetfaceVideoView)

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (UIView *)view {
  return [[NetfaceVideoView alloc] init];
}

RCT_EXPORT_VIEW_PROPERTY(streamRole, NSString)
RCT_EXPORT_VIEW_PROPERTY(streamId, NSString)
RCT_EXPORT_VIEW_PROPERTY(viewMode, NSString)
RCT_EXPORT_VIEW_PROPERTY(active, BOOL)
@end

@interface NetfaceRtc : RCTEventEmitter <RCTBridgeModule, ZegoEventHandler, AVAudioPlayerDelegate>
@end

@implementation NetfaceRtc {
  BOOL _hasListeners;
  ZegoExpressEngine *_engine;
  NSString *_activeRoomId;
  NSMutableSet<NSString *> *_activePlayingStreams;
  AVAudioRecorder *_micTestRecorder;
  AVAudioPlayer *_micTestPlayer;
  NSTimer *_micTestPlaybackTimer;
  NSURL *_micTestFileUrl;
}

RCT_EXPORT_MODULE(NetfaceRtc)

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (instancetype)init {
  if (self = [super init]) {
    _activeRoomId = @"";
    _activePlayingStreams = [NSMutableSet set];
  }
  return self;
}

- (NSArray<NSString *> *)supportedEvents {
  return @[
    @"NetfaceRtc:debugError",
    @"NetfaceRtc:roomStateUpdate",
    @"NetfaceRtc:roomStreamUpdate",
    @"NetfaceRtc:publisherStateUpdate",
    @"NetfaceRtc:playerStateUpdate",
    @"NetfaceRtc:capturedSoundLevel",
    @"NetfaceRtc:audioRouteChange",
    @"NetfaceRtc:publisherFirstFrame",
    @"NetfaceRtc:playerFirstFrame",
    @"NetfaceRtc:videoSizeChanged",
    @"NetfaceRtc:localDeviceException",
    @"NetfaceRtc:micPlaybackState",
  ];
}

- (void)startObserving {
  @synchronized(self) {
    _hasListeners = YES;
  }
}
- (void)stopObserving {
  @synchronized(self) {
    _hasListeners = NO;
  }
}

- (void)emitEvent:(NSString *)name body:(NSDictionary *)body {
  BOOL listening = NO;
  @synchronized(self) {
    listening = _hasListeners;
  }
  if (!listening) return;
  dispatch_async(dispatch_get_main_queue(), ^{
    BOOL stillListening = NO;
    @synchronized(self) {
      stillListening = self->_hasListeners;
    }
    if (stillListening) {
      [self sendEventWithName:name body:body];
    }
  });
}

- (NSString *)mapAudioRoute:(ZegoAudioRoute)route {
  switch (route) {
    case ZegoAudioRouteSpeaker: return @"speaker";
    case ZegoAudioRouteHeadphone: return @"headphone";
    case ZegoAudioRouteBluetooth: return @"bluetooth";
    case ZegoAudioRouteReceiver: return @"receiver";
    case ZegoAudioRouteExternalUSB: return @"usb";
    case ZegoAudioRouteAirPlay: return @"airplay";
    default: return @"unknown";
  }
}

- (ZegoScenario)mapScenario:(NSInteger)scenario {
  switch (scenario) {
    case 3: return ZegoScenarioStandardVideoCall;
    case 4: return ZegoScenarioHighQualityVideoCall;
    case 5: return ZegoScenarioStandardChatroom;
    case 6: return ZegoScenarioHighQualityChatroom;
    case 7: return ZegoScenarioBroadcast;
    case 8: return ZegoScenarioKaraoke;
    default: return ZegoScenarioDefault;
  }
}

#pragma mark - ZegoEventHandler

- (void)onDebugError:(int)errorCode funcName:(NSString *)funcName info:(NSString *)info {
  [self emitEvent:@"NetfaceRtc:debugError" body:@{
    @"errorCode": @(errorCode),
    @"funcName": funcName ?: @"",
    @"info": info ?: @"",
  }];
}

- (void)onRoomStateUpdate:(ZegoRoomState)state errorCode:(int)errorCode extendedData:(nullable NSDictionary *)extendedData roomID:(NSString *)roomID {
  [self emitEvent:@"NetfaceRtc:roomStateUpdate" body:@{
    @"roomId": roomID ?: @"",
    @"state": @((NSInteger)state),
    @"errorCode": @(errorCode),
  }];
}

- (void)onRoomStreamUpdate:(ZegoUpdateType)updateType streamList:(NSArray<ZegoStream *> *)streamList extendedData:(nullable NSDictionary *)extendedData roomID:(NSString *)roomID {
  NSMutableArray *arr = [NSMutableArray arrayWithCapacity:streamList.count];
  for (ZegoStream *item in streamList) {
    [arr addObject:@{
      @"streamId": item.streamID ?: @"",
      @"userId": item.user.userID ?: @"",
      @"userName": item.user.userName ?: @"",
      @"extraInfo": item.extraInfo ?: @"",
    }];
  }
  [self emitEvent:@"NetfaceRtc:roomStreamUpdate" body:@{
    @"roomId": roomID ?: @"",
    @"updateType": @((NSInteger)updateType),
    @"streamList": arr,
  }];
}

- (void)onPublisherStateUpdate:(ZegoPublisherState)state errorCode:(int)errorCode extendedData:(nullable NSDictionary *)extendedData streamID:(NSString *)streamID {
  [self emitEvent:@"NetfaceRtc:publisherStateUpdate" body:@{
    @"streamId": streamID ?: @"",
    @"state": @((NSInteger)state),
    @"errorCode": @(errorCode),
  }];
}

- (void)onPlayerStateUpdate:(ZegoPlayerState)state errorCode:(int)errorCode extendedData:(nullable NSDictionary *)extendedData streamID:(NSString *)streamID {
  [self emitEvent:@"NetfaceRtc:playerStateUpdate" body:@{
    @"streamId": streamID ?: @"",
    @"state": @((NSInteger)state),
    @"errorCode": @(errorCode),
  }];
}

- (void)onCapturedSoundLevelUpdate:(NSNumber *)soundLevel {
  [self emitEvent:@"NetfaceRtc:capturedSoundLevel" body:@{
    @"soundLevel": soundLevel ?: @(0),
  }];
}

- (void)onAudioRouteChange:(ZegoAudioRoute)audioRoute {
  [self emitEvent:@"NetfaceRtc:audioRouteChange" body:@{
    @"route": [self mapAudioRoute:audioRoute],
  }];
}

- (void)onPublisherCapturedVideoFirstFrame:(ZegoPublishChannel)channel {
  [self emitEvent:@"NetfaceRtc:publisherFirstFrame" body:@{
    @"channel": @((NSInteger)channel),
  }];
}

- (void)onPlayerRecvVideoFirstFrame:(NSString *)streamID {
  [self emitEvent:@"NetfaceRtc:playerFirstFrame" body:@{
    @"streamId": streamID ?: @"",
  }];
}

- (void)onPublisherVideoSizeChanged:(CGSize)size channel:(ZegoPublishChannel)channel {
  [self emitEvent:@"NetfaceRtc:videoSizeChanged" body:@{
    @"role": @"local",
    @"streamId": @"",
    @"width": @((NSInteger)size.width),
    @"height": @((NSInteger)size.height),
  }];
}

- (void)onPlayerVideoSizeChanged:(CGSize)size streamID:(NSString *)streamID {
  [self emitEvent:@"NetfaceRtc:videoSizeChanged" body:@{
    @"role": @"remote",
    @"streamId": streamID ?: @"",
    @"width": @((NSInteger)size.width),
    @"height": @((NSInteger)size.height),
  }];
}

- (void)onLocalDeviceExceptionOccurred:(ZegoDeviceExceptionType)exceptionType deviceType:(ZegoDeviceType)deviceType deviceID:(NSString *)deviceID {
  [self emitEvent:@"NetfaceRtc:localDeviceException" body:@{
    @"exceptionType": @((NSInteger)exceptionType),
    @"deviceType": @((NSInteger)deviceType),
    @"deviceId": deviceID ?: @"",
  }];
}

#pragma mark - React Methods

RCT_EXPORT_METHOD(requestPermissions:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL camOk) {
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL micOk) {
      BOOL granted = camOk && micOk;
      NSString *msg = @"";
      if (!granted) {
        if (!camOk && !micOk) msg = @"请在系统设置中授予相机和麦克风权限后再进入云握手";
        else if (!camOk) msg = @"请在系统设置中授予相机权限后再进入云握手";
        else msg = @"请在系统设置中授予麦克风权限后再进入云握手";
      }
      resolve(@{
        @"granted": @(granted),
        @"cameraGranted": @(camOk),
        @"micGranted": @(micOk),
        @"bluetoothGranted": @(YES),
        @"message": msg,
      });
    }];
  }];
}

RCT_EXPORT_METHOD(createEngine:(double)appId appSign:(NSString *)appSign scenario:(NSInteger)scenario resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (appId <= 0 || appSign.length == 0) {
      reject(@"E_PARAM", @"无效的 ZEGO appId 或 appSign", nil);
      return;
    }
    void (^createNow)(void) = ^{
      ZegoEngineProfile *profile = [[ZegoEngineProfile alloc] init];
      profile.appID = (unsigned int)appId;
      profile.appSign = appSign;
      profile.scenario = [self mapScenario:scenario];
      ZegoExpressEngine *inst = [ZegoExpressEngine createEngineWithProfile:profile eventHandler:self];
      if (!inst) {
        reject(@"E_ZEGO_INIT", @"初始化音视频引擎失败", nil);
        return;
      }
      self->_engine = inst;
      self->_activeRoomId = @"";
      [self->_activePlayingStreams removeAllObjects];
      [[YayaNetfaceVideoRegistry shared] setEngine:inst];

      ZegoVideoConfig *cfg = [ZegoVideoConfig configWithPreset:ZegoVideoConfigPreset720P];
      cfg.captureResolution = CGSizeMake(720, 1280);
      cfg.encodeResolution = CGSizeMake(720, 1280);
      cfg.fps = 20;
      cfg.bitrate = 1200;
      [inst setVideoConfig:cfg];
      [inst useFrontCamera:YES];
      [inst setVideoMirrorMode:ZegoVideoMirrorModeOnlyPreviewMirror];
      [inst muteMicrophone:YES];
      [inst enableCamera:NO];
      [inst setAudioRouteToSpeaker:YES];
      resolve(@(YES));
    };

    if (self->_engine) {
      self->_engine = nil;
      [[YayaNetfaceVideoRegistry shared] setEngine:nil];
      [ZegoExpressEngine destroyEngine:^{
        dispatch_async(dispatch_get_main_queue(), createNow);
      }];
    } else {
      createNow();
    }
  });
}

RCT_EXPORT_METHOD(destroyEngine:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    ZegoExpressEngine *eng = self->_engine;
    self->_engine = nil;
    NSString *roomId = self->_activeRoomId;
    self->_activeRoomId = @"";
    NSArray<NSString *> *streams = self->_activePlayingStreams.allObjects;
    [self->_activePlayingStreams removeAllObjects];
    [[YayaNetfaceVideoRegistry shared] setEngine:nil];
    [UIApplication sharedApplication].idleTimerDisabled = NO;

    if (!eng) {
      resolve(@(YES));
      return;
    }
    [eng stopSoundLevelMonitor];
    [eng muteMicrophone:YES];
    [eng enableCamera:NO];
    [eng stopPublishingStream];
    [eng stopPreview];
    for (NSString *sid in streams) { [eng stopPlayingStream:sid]; }
    if (roomId.length > 0) { [eng logoutRoom:roomId]; }
    [eng setEventHandler:nil];
    [ZegoExpressEngine destroyEngine:^{
      resolve(@(YES));
    }];
  });
}

RCT_EXPORT_METHOD(startPreview:(BOOL)mirror resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self->_engine) {
      reject(@"E_STATE", @"音视频引擎未初始化", nil);
      return;
    }
    [self->_engine setVideoMirrorMode:mirror ? ZegoVideoMirrorModeOnlyPreviewMirror : ZegoVideoMirrorModeNoMirror];
    [[YayaNetfaceVideoRegistry shared] setPreviewWanted:YES];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(stopPreview:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [[YayaNetfaceVideoRegistry shared] setPreviewWanted:NO];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(loginRoom:(NSString *)roomId userId:(NSString *)userId userName:(NSString *)userName resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self->_engine) {
      reject(@"E_STATE", @"音视频引擎未初始化", nil);
      return;
    }
    if (roomId.length == 0 || userId.length == 0) {
      reject(@"E_PARAM", @"缺少有效的房间或用户标识", nil);
      return;
    }
    self->_activeRoomId = [roomId copy];
    ZegoUser *user = [ZegoUser userWithUserID:userId userName:(userName.length > 0 ? userName : userId)];
    ZegoRoomConfig *cfg = [ZegoRoomConfig defaultConfig];
    cfg.isUserStatusNotify = YES;
    [self->_engine loginRoom:roomId user:user config:cfg];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(logoutRoom:(NSString *)roomId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    NSArray<NSString *> *streams = self->_activePlayingStreams.allObjects;
    [self->_activePlayingStreams removeAllObjects];
    self->_activeRoomId = @"";
    for (NSString *sid in streams) {
      [[YayaNetfaceVideoRegistry shared] setPlayingStream:sid wanted:NO];
    }
    [[YayaNetfaceVideoRegistry shared] setPreviewWanted:NO];
    if (self->_engine) {
      [self->_engine stopPublishingStream];
      if (roomId.length > 0) [self->_engine logoutRoom:roomId];
      else [self->_engine logoutRoom];
    }
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(startPublishingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self->_engine) {
      reject(@"E_STATE", @"音视频引擎未初始化", nil);
      return;
    }
    [self->_engine startPublishingStream:streamId];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(stopPublishingStream:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self->_engine stopPublishingStream];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(startPlayingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (streamId.length == 0) {
      reject(@"E_PARAM", @"缺少有效的 streamId", nil);
      return;
    }
    if (!self->_engine) {
      reject(@"E_STATE", @"音视频引擎未初始化", nil);
      return;
    }
    [self->_activePlayingStreams addObject:streamId];
    [[YayaNetfaceVideoRegistry shared] setPlayingStream:streamId wanted:YES];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(stopPlayingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (streamId.length == 0) {
      resolve(@(YES));
      return;
    }
    [self->_activePlayingStreams removeObject:streamId];
    [[YayaNetfaceVideoRegistry shared] setPlayingStream:streamId wanted:NO];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(muteMicrophone:(BOOL)mute) {
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_engine muteMicrophone:mute]; });
}

RCT_EXPORT_METHOD(mutePlayStreamAudio:(NSString *)streamId mute:(BOOL)mute) {
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_engine mutePlayStreamAudio:mute streamID:streamId]; });
}

RCT_EXPORT_METHOD(enableCamera:(BOOL)enable) {
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_engine enableCamera:enable]; });
}

RCT_EXPORT_METHOD(useFrontCamera:(BOOL)front) {
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_engine useFrontCamera:front]; });
}

RCT_EXPORT_METHOD(setAudioRouteToSpeaker:(BOOL)speaker) {
  dispatch_async(dispatch_get_main_queue(), ^{ [self->_engine setAudioRouteToSpeaker:speaker]; });
}

RCT_EXPORT_METHOD(getAudioRoute:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (!self->_engine) { resolve(@"unknown"); return; }
    resolve([self mapAudioRoute:[self->_engine getAudioRouteType]]);
  });
}

- (void)stopZegoMicTestPlayback {
  if (_micTestPlaybackTimer) {
    [_micTestPlaybackTimer invalidate];
    _micTestPlaybackTimer = nil;
  }
  if (_micTestPlayer) {
    BOOL wasPlaying = _micTestPlayer.isPlaying;
    _micTestPlayer.delegate = nil;
    [_micTestPlayer stop];
    _micTestPlayer = nil;
    if (wasPlaying) {
      [self emit:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(NO) }];
      [self emit:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
    }
  }
}

- (void)stopZegoMicTestRecorder {
  if (_micTestRecorder) {
    [_micTestRecorder stop];
    _micTestRecorder = nil;
  }
}

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_micTestPlaybackTimer) {
      [self->_micTestPlaybackTimer invalidate];
      self->_micTestPlaybackTimer = nil;
    }
    self->_micTestPlayer = nil;
    [self emit:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(NO) }];
    [self emit:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
  });
}

RCT_EXPORT_METHOD(startSoundLevelMonitor:(NSInteger)intervalMs) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopZegoMicTestPlayback];
    [self stopZegoMicTestRecorder];
    unsigned int safeMs = (unsigned int)MAX(100, MIN(3000, intervalMs));
    [self->_engine startSoundLevelMonitor:safeMs];
    if (self->_activeRoomId.length == 0) {
      NSURL *fileUrl = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:@"yaya_netface_mictest.m4a"]];
      [[NSFileManager defaultManager] removeItemAtURL:fileUrl error:nil];
      NSDictionary *settings = @{
        AVFormatIDKey: @(kAudioFormatMPEG4AAC),
        AVSampleRateKey: @(24000.0),
        AVNumberOfChannelsKey: @(1),
        AVEncoderAudioQualityKey: @(AVAudioQualityMedium),
      };
      AVAudioRecorder *rec = [[AVAudioRecorder alloc] initWithURL:fileUrl settings:settings error:nil];
      if (rec && [rec record]) {
        self->_micTestFileUrl = fileUrl;
        self->_micTestRecorder = rec;
      }
    }
  });
}

RCT_EXPORT_METHOD(stopSoundLevelMonitor) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopZegoMicTestRecorder];
    [self->_engine stopSoundLevelMonitor];
  });
}

RCT_EXPORT_METHOD(playMicTestRecording:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopZegoMicTestRecorder];
    [self stopZegoMicTestPlayback];
    NSURL *fileUrl = self->_micTestFileUrl;
    if (!fileUrl || ![[NSFileManager defaultManager] fileExistsAtPath:fileUrl.path]) {
      resolve(@(NO));
      return;
    }
    NSError *err = nil;
    AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithContentsOfURL:fileUrl error:&err];
    if (!player || err || player.duration < 0.08) {
      resolve(@(NO));
      return;
    }
    player.delegate = self;
    player.meteringEnabled = YES;
    [player prepareToPlay];
    if (![player play]) {
      resolve(@(NO));
      return;
    }
    self->_micTestPlayer = player;
    [self emit:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(YES) }];
    __weak NetfaceRtc *weakSelf = self;
    self->_micTestPlaybackTimer = [NSTimer scheduledTimerWithTimeInterval:0.08
                                                                  repeats:YES
                                                                    block:^(__unused NSTimer *timer) {
      NetfaceRtc *strongSelf = weakSelf;
      if (!strongSelf || !strongSelf->_micTestPlayer || !strongSelf->_micTestPlayer.isPlaying) return;
      [strongSelf->_micTestPlayer updateMeters];
      float power = [strongSelf->_micTestPlayer averagePowerForChannel:0];
      float norm = MAX(0.0f, MIN(1.0f, (power + 55.0f) / 55.0f));
      double level = round((double)(powf(norm, 1.3f) * 100.0f));
      [strongSelf emit:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(level) }];
    }];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(stopMicTestPlayback) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopZegoMicTestPlayback];
  });
}

RCT_EXPORT_METHOD(setKeepScreenOn:(BOOL)enable) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [UIApplication sharedApplication].idleTimerDisabled = enable;
  });
}
@end
#else

static NSString *YayaFallbackAudioRouteFromSession(void) {
  AVAudioSessionRouteDescription *route = [AVAudioSession sharedInstance].currentRoute;
  for (AVAudioSessionPortDescription *outPort in route.outputs) {
    AVAudioSessionPort type = outPort.portType;
    if ([type isEqualToString:AVAudioSessionPortBuiltInSpeaker]) return @"speaker";
    if ([type isEqualToString:AVAudioSessionPortBuiltInReceiver]) return @"receiver";
    if ([type isEqualToString:AVAudioSessionPortBluetoothA2DP] ||
        [type isEqualToString:AVAudioSessionPortBluetoothHFP] ||
        [type isEqualToString:AVAudioSessionPortBluetoothLE]) {
      return @"bluetooth";
    }
    if ([type isEqualToString:AVAudioSessionPortHeadphones]) return @"headphone";
    if ([type isEqualToString:AVAudioSessionPortUSBAudio]) return @"usb";
    if ([type isEqualToString:AVAudioSessionPortAirPlay]) return @"airplay";
  }
  return @"unknown";
}

@interface YayaLocalPreviewController : NSObject
+ (instancetype)shared;
- (void)attachLocalView:(UIView *)view viewMode:(NSString *)viewMode;
- (void)detachLocalView:(UIView *)view;
- (void)updateLocalViewMode:(NSString *)viewMode;
- (void)layoutPreviewLayerForView:(UIView *)view;
- (void)startPreviewWithMirror:(BOOL)mirror firstFrameCallback:(nullable void (^)(void))onFirstFrame;
- (void)stopPreview;
- (void)setCameraEnabled:(BOOL)enabled;
- (void)setFrontCamera:(BOOL)front;
@end

@implementation YayaLocalPreviewController {
  dispatch_queue_t _sessionQueue;
  AVCaptureSession *_session;
  AVCaptureDeviceInput *_videoInput;
  AVCaptureVideoPreviewLayer *_previewLayer;
  __weak UIView *_localView;
  NSString *_viewMode;
  BOOL _previewWanted;
  BOOL _cameraEnabled;
  BOOL _frontCamera;
  BOOL _mirror;
  NSUInteger _sessionGen;
  void (^_firstFrameCallback)(void);
}

+ (instancetype)shared {
  static YayaLocalPreviewController *inst;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    inst = [[YayaLocalPreviewController alloc] init];
  });
  return inst;
}

- (instancetype)init {
  if (self = [super init]) {
    _sessionQueue = dispatch_queue_create("com.yaya.netface.localPreview", DISPATCH_QUEUE_SERIAL);
    _viewMode = @"fit";
    _cameraEnabled = YES;
    _frontCamera = YES;
    _mirror = YES;
  }
  return self;
}

- (AVCaptureDevice *)cameraForFront:(BOOL)front {
  AVCaptureDevicePosition pos = front ? AVCaptureDevicePositionFront : AVCaptureDevicePositionBack;
  AVCaptureDeviceDiscoverySession *discovery = [AVCaptureDeviceDiscoverySession
      discoverySessionWithDeviceTypes:@[ AVCaptureDeviceTypeBuiltInWideAngleCamera ]
                            mediaType:AVMediaTypeVideo
                             position:pos];
  return discovery.devices.firstObject;
}

- (void)applyLayerConfigOnMain {
  if (!_previewLayer) return;
  _previewLayer.videoGravity = [_viewMode isEqualToString:@"fill"]
      ? AVLayerVideoGravityResizeAspectFill
      : AVLayerVideoGravityResizeAspect;
  AVCaptureConnection *conn = _previewLayer.connection;
  if (conn && conn.isVideoMirroringSupported) {
    conn.automaticallyAdjustsVideoMirroring = NO;
    conn.videoMirrored = (_frontCamera && _mirror);
  }
  UIView *host = _localView;
  if (host) {
    _previewLayer.frame = host.bounds;
    if (_previewLayer.superlayer != host.layer) {
      [_previewLayer removeFromSuperlayer];
      [host.layer insertSublayer:_previewLayer atIndex:0];
    }
  }
}

- (void)attachLocalView:(UIView *)view viewMode:(NSString *)viewMode {
  __weak UIView *weakView = view;
  NSString *modeCopy = viewMode.length ? [viewMode copy] : @"fit";
  void (^work)(void) = ^{
    UIView *strongView = weakView;
    if (!strongView) return;
    self->_localView = strongView;
    self->_viewMode = modeCopy;
    if (self->_previewLayer) {
      [self applyLayerConfigOnMain];
    }
  };
  if ([NSThread isMainThread]) work();
  else dispatch_async(dispatch_get_main_queue(), work);
}

- (void)detachLocalView:(UIView *)view {
  __weak UIView *weakView = view;
  void (^work)(void) = ^{
    UIView *strongView = weakView;
    if (!strongView || self->_localView == strongView) {
      if (strongView && self->_previewLayer.superlayer == strongView.layer) {
        [self->_previewLayer removeFromSuperlayer];
      } else if (!strongView && self->_localView == nil && self->_previewLayer.superlayer) {
        [self->_previewLayer removeFromSuperlayer];
      }
      if (!strongView || self->_localView == strongView) {
        self->_localView = nil;
      }
    }
  };
  if ([NSThread isMainThread]) work();
  else dispatch_async(dispatch_get_main_queue(), work);
}

- (void)updateLocalViewMode:(NSString *)viewMode {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_viewMode = viewMode.length ? [viewMode copy] : @"fit";
    [self applyLayerConfigOnMain];
  });
}

- (void)layoutPreviewLayerForView:(UIView *)view {
  if (![NSThread isMainThread]) {
    dispatch_async(dispatch_get_main_queue(), ^{
      [self layoutPreviewLayerForView:view];
    });
    return;
  }
  if (_localView == view && _previewLayer) {
    _previewLayer.frame = view.bounds;
  }
}

- (void)configureSessionInputLocked {
  if (!_session) return;
  [_session beginConfiguration];
  if (_videoInput) {
    [_session removeInput:_videoInput];
    _videoInput = nil;
  }
  if (_cameraEnabled) {
    AVCaptureDevice *device = [self cameraForFront:_frontCamera] ?: [self cameraForFront:!_frontCamera];
    if (device) {
      NSError *err = nil;
      AVCaptureDeviceInput *input = [AVCaptureDeviceInput deviceInputWithDevice:device error:&err];
      if (input && [_session canAddInput:input]) {
        [_session addInput:input];
        _videoInput = input;
      }
    }
  }
  [_session commitConfiguration];
}

- (void)startPreviewWithMirror:(BOOL)mirror firstFrameCallback:(nullable void (^)(void))onFirstFrame {
  dispatch_async(_sessionQueue, ^{
    self->_sessionGen += 1;
    NSUInteger gen = self->_sessionGen;
    self->_mirror = mirror;
    self->_previewWanted = YES;
    self->_firstFrameCallback = [onFirstFrame copy];
    if (!self->_session) {
      self->_session = [[AVCaptureSession alloc] init];
      self->_session.sessionPreset = AVCaptureSessionPresetHigh;
    }
    [self configureSessionInputLocked];
    if (self->_cameraEnabled && !self->_session.isRunning) {
      [self->_session startRunning];
    }
    AVCaptureSession *sessionRef = self->_session;
    BOOL running = self->_session.isRunning;
    void (^cb)(void) = self->_firstFrameCallback;
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self->_sessionGen != gen || !self->_previewWanted) return;
      if (!self->_previewLayer || self->_previewLayer.session != sessionRef) {
        [self->_previewLayer removeFromSuperlayer];
        self->_previewLayer = [AVCaptureVideoPreviewLayer layerWithSession:sessionRef];
      }
      self->_previewLayer.hidden = !self->_cameraEnabled;
      [self applyLayerConfigOnMain];
      if (running && cb) {
        cb();
      }
    });
  });
}

- (void)stopPreview {
  dispatch_async(_sessionQueue, ^{
    self->_sessionGen += 1;
    self->_previewWanted = NO;
    self->_firstFrameCallback = nil;
    if (self->_session.isRunning) {
      [self->_session stopRunning];
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      if (self->_previewWanted) return;
      [self->_previewLayer removeFromSuperlayer];
      self->_previewLayer = nil;
    });
  });
}

- (void)setCameraEnabled:(BOOL)enabled {
  dispatch_async(_sessionQueue, ^{
    self->_cameraEnabled = enabled;
    if (!self->_session) return;
    [self configureSessionInputLocked];
    if (enabled && self->_previewWanted) {
      if (!self->_session.isRunning) [self->_session startRunning];
    } else if (!enabled && self->_session.isRunning) {
      [self->_session stopRunning];
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      self->_previewLayer.hidden = !enabled;
      [self applyLayerConfigOnMain];
    });
  });
}

- (void)setFrontCamera:(BOOL)front {
  dispatch_async(_sessionQueue, ^{
    if (self->_frontCamera == front) return;
    self->_frontCamera = front;
    if (self->_session && self->_previewWanted && self->_cameraEnabled) {
      [self configureSessionInputLocked];
      dispatch_async(dispatch_get_main_queue(), ^{
        [self applyLayerConfigOnMain];
      });
    }
  });
}

@end

@interface NetfaceVideoView : UIView
@property (nonatomic, copy) NSString *streamRole;
@property (nonatomic, copy) NSString *streamId;
@property (nonatomic, copy) NSString *viewMode;
@property (nonatomic, assign) BOOL active;
@end

@implementation NetfaceVideoView
- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    self.backgroundColor = [UIColor blackColor];
    self.clipsToBounds = YES;
    _streamRole = @"remote";
    _streamId = @"";
    _viewMode = @"fit";
    _active = YES;
  }
  return self;
}

- (void)syncLocalBinding {
  if (_active && [_streamRole isEqualToString:@"local"] && self.window != nil) {
    [[YayaLocalPreviewController shared] attachLocalView:self viewMode:_viewMode];
  } else {
    [[YayaLocalPreviewController shared] detachLocalView:self];
  }
}

- (void)setStreamRole:(NSString *)streamRole {
  _streamRole = [streamRole copy] ?: @"remote";
  [self syncLocalBinding];
}

- (void)setViewMode:(NSString *)viewMode {
  _viewMode = [viewMode copy] ?: @"fit";
  if ([_streamRole isEqualToString:@"local"]) {
    [[YayaLocalPreviewController shared] updateLocalViewMode:_viewMode];
  }
}

- (void)setActive:(BOOL)active {
  _active = active;
  [self syncLocalBinding];
}

- (void)didMoveToWindow {
  [super didMoveToWindow];
  [self syncLocalBinding];
}

- (void)layoutSubviews {
  [super layoutSubviews];
  if ([_streamRole isEqualToString:@"local"]) {
    [[YayaLocalPreviewController shared] layoutPreviewLayerForView:self];
  }
}
@end

@interface NetfaceVideoViewManager : RCTViewManager
@end

@implementation NetfaceVideoViewManager
RCT_EXPORT_MODULE(NetfaceVideoView)

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (UIView *)view {
  return [[NetfaceVideoView alloc] init];
}

RCT_EXPORT_VIEW_PROPERTY(streamRole, NSString)
RCT_EXPORT_VIEW_PROPERTY(streamId, NSString)
RCT_EXPORT_VIEW_PROPERTY(viewMode, NSString)
RCT_EXPORT_VIEW_PROPERTY(active, BOOL)
@end

@interface NetfaceRtc : RCTEventEmitter <RCTBridgeModule, AVAudioPlayerDelegate>
@end

@implementation NetfaceRtc {
  BOOL _hasListeners;
  BOOL _micMuted;
  BOOL _speakerRouteOn;
  BOOL _observingAudioRoute;
  AVAudioRecorder *_levelRecorder;
  NSTimer *_levelTimer;
  AVAudioPlayer *_playbackPlayer;
  NSTimer *_playbackTimer;
  NSURL *_micTestFileUrl;
}

RCT_EXPORT_MODULE(NetfaceRtc)

+ (BOOL)requiresMainQueueSetup {
  return YES;
}

- (instancetype)init {
  if (self = [super init]) {
    _speakerRouteOn = YES;
  }
  return self;
}

- (void)startObserving {
  _hasListeners = YES;
}

- (void)stopObserving {
  _hasListeners = NO;
}

- (void)emitFallbackEvent:(NSString *)name body:(NSDictionary *)body {
  if (!_hasListeners) return;
  [self sendEventWithName:name body:body ?: @{}];
}

- (void)handleAudioRouteChange:(NSNotification *)note {
  NSString *route = YayaFallbackAudioRouteFromSession();
  [self emitFallbackEvent:@"NetfaceRtc:audioRouteChange" body:@{ @"route": route }];
}

- (void)stopFallbackSoundMonitor {
  if (_levelTimer) {
    [_levelTimer invalidate];
    _levelTimer = nil;
  }
  if (_levelRecorder) {
    [_levelRecorder stop];
    _levelRecorder = nil;
  }
}

- (void)stopFallbackMicPlayback {
  if (_playbackTimer) {
    [_playbackTimer invalidate];
    _playbackTimer = nil;
  }
  if (_playbackPlayer) {
    BOOL wasPlaying = _playbackPlayer.isPlaying;
    _playbackPlayer.delegate = nil;
    [_playbackPlayer stop];
    _playbackPlayer = nil;
    if (wasPlaying) {
      [self emitFallbackEvent:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(NO) }];
      [self emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
    }
  }
}

- (void)audioPlayerDidFinishPlaying:(AVAudioPlayer *)player successfully:(BOOL)flag {
  dispatch_async(dispatch_get_main_queue(), ^{
    if (self->_playbackTimer) {
      [self->_playbackTimer invalidate];
      self->_playbackTimer = nil;
    }
    self->_playbackPlayer = nil;
    [self emitFallbackEvent:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(NO) }];
    [self emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
  });
}

- (void)dealloc {
  if (_observingAudioRoute) {
    [[NSNotificationCenter defaultCenter] removeObserver:self];
    _observingAudioRoute = NO;
  }
  if (_levelTimer) {
    [_levelTimer invalidate];
    _levelTimer = nil;
  }
  if (_levelRecorder) {
    [_levelRecorder stop];
    _levelRecorder = nil;
  }
  if (_playbackTimer) {
    [_playbackTimer invalidate];
    _playbackTimer = nil;
  }
  if (_playbackPlayer) {
    _playbackPlayer.delegate = nil;
    [_playbackPlayer stop];
    _playbackPlayer = nil;
  }
}

- (NSArray<NSString *> *)supportedEvents {
  return @[
    @"NetfaceRtc:debugError",
    @"NetfaceRtc:roomStateUpdate",
    @"NetfaceRtc:roomStreamUpdate",
    @"NetfaceRtc:publisherStateUpdate",
    @"NetfaceRtc:playerStateUpdate",
    @"NetfaceRtc:capturedSoundLevel",
    @"NetfaceRtc:audioRouteChange",
    @"NetfaceRtc:publisherFirstFrame",
    @"NetfaceRtc:playerFirstFrame",
    @"NetfaceRtc:videoSizeChanged",
    @"NetfaceRtc:localDeviceException",
    @"NetfaceRtc:micPlaybackState",
  ];
}

RCT_EXPORT_METHOD(requestPermissions:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [AVCaptureDevice requestAccessForMediaType:AVMediaTypeVideo completionHandler:^(BOOL camOk) {
    [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL micOk) {
      BOOL granted = camOk && micOk;
      NSString *msg = @"";
      if (!granted) {
        if (!camOk && !micOk) msg = @"请在系统设置中授予相机和麦克风权限后再进入云握手";
        else if (!camOk) msg = @"请在系统设置中授予相机权限后再进入云握手";
        else msg = @"请在系统设置中授予麦克风权限后再进入云握手";
      }
      resolve(@{
        @"granted": @(granted),
        @"cameraGranted": @(camOk),
        @"micGranted": @(micOk),
        @"bluetoothGranted": @(YES),
        @"message": msg,
      });
    }];
  }];
}

RCT_EXPORT_METHOD(createEngine:(double)appId appSign:(NSString *)appSign scenario:(NSInteger)scenario resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    AVAudioSession *session = [AVAudioSession sharedInstance];
    NSError *err = nil;
    [session setCategory:AVAudioSessionCategoryPlayAndRecord
             withOptions:AVAudioSessionCategoryOptionDefaultToSpeaker |
                         AVAudioSessionCategoryOptionAllowBluetoothHFP |
                         AVAudioSessionCategoryOptionAllowBluetoothA2DP
                   error:&err];
    [session setMode:AVAudioSessionModeVideoChat error:nil];
    [session setActive:YES error:nil];
    if (!self->_observingAudioRoute) {
      [[NSNotificationCenter defaultCenter] addObserver:self
                                               selector:@selector(handleAudioRouteChange:)
                                                   name:AVAudioSessionRouteChangeNotification
                                                 object:session];
      self->_observingAudioRoute = YES;
    }
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(destroyEngine:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopFallbackMicPlayback];
    [self stopFallbackSoundMonitor];
    if (self->_micTestFileUrl) {
      [[NSFileManager defaultManager] removeItemAtURL:self->_micTestFileUrl error:nil];
      self->_micTestFileUrl = nil;
    }
    [[YayaLocalPreviewController shared] stopPreview];
    if (self->_observingAudioRoute) {
      [[NSNotificationCenter defaultCenter] removeObserver:self
                                                      name:AVAudioSessionRouteChangeNotification
                                                    object:nil];
      self->_observingAudioRoute = NO;
    }
    [UIApplication sharedApplication].idleTimerDisabled = NO;
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(startPreview:(BOOL)mirror resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  __weak NetfaceRtc *weakSelf = self;
  [[YayaLocalPreviewController shared] startPreviewWithMirror:mirror
                                           firstFrameCallback:^{
    [weakSelf emitFallbackEvent:@"NetfaceRtc:publisherFirstFrame" body:@{}];
  }];
  resolve(@(YES));
}

RCT_EXPORT_METHOD(stopPreview:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [[YayaLocalPreviewController shared] stopPreview];
  resolve(@(YES));
}

RCT_EXPORT_METHOD(loginRoom:(NSString *)roomId userId:(NSString *)userId userName:(NSString *)userName resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  reject(@"E_ZEGO_UNAVAILABLE", @"当前 iOS 构建未集成 ZegoExpressEngine SDK，请在 ios 目录执行 pod install 后重新构建", nil);
}

RCT_EXPORT_METHOD(logoutRoom:(NSString *)roomId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(@(YES));
}

RCT_EXPORT_METHOD(startPublishingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  reject(@"E_ZEGO_UNAVAILABLE", @"当前 iOS 构建未集成 ZegoExpressEngine SDK，请在 ios 目录执行 pod install 后重新构建", nil);
}

RCT_EXPORT_METHOD(stopPublishingStream:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(@(YES));
}

RCT_EXPORT_METHOD(startPlayingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  reject(@"E_ZEGO_UNAVAILABLE", @"当前 iOS 构建未集成 ZegoExpressEngine SDK，请在 ios 目录执行 pod install 后重新构建", nil);
}

RCT_EXPORT_METHOD(stopPlayingStream:(NSString *)streamId resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  resolve(@(YES));
}

RCT_EXPORT_METHOD(muteMicrophone:(BOOL)mute) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_micMuted = mute;
    if (mute) {
      [self emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
    }
  });
}

RCT_EXPORT_METHOD(mutePlayStreamAudio:(NSString *)streamId mute:(BOOL)mute) {}

RCT_EXPORT_METHOD(enableCamera:(BOOL)enable) {
  [[YayaLocalPreviewController shared] setCameraEnabled:enable];
}

RCT_EXPORT_METHOD(useFrontCamera:(BOOL)front) {
  [[YayaLocalPreviewController shared] setFrontCamera:front];
}

RCT_EXPORT_METHOD(setAudioRouteToSpeaker:(BOOL)speaker) {
  dispatch_async(dispatch_get_main_queue(), ^{
    self->_speakerRouteOn = speaker;
    AVAudioSession *session = [AVAudioSession sharedInstance];
    AVAudioSessionPortOverride portOverride =
        speaker ? AVAudioSessionPortOverrideSpeaker : AVAudioSessionPortOverrideNone;
    [session overrideOutputAudioPort:portOverride error:nil];
    NSString *route = YayaFallbackAudioRouteFromSession();
    [self emitFallbackEvent:@"NetfaceRtc:audioRouteChange" body:@{ @"route": route }];
  });
}

RCT_EXPORT_METHOD(getAudioRoute:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    resolve(YayaFallbackAudioRouteFromSession());
  });
}

RCT_EXPORT_METHOD(startSoundLevelMonitor:(NSInteger)intervalMs) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopFallbackMicPlayback];
    [self stopFallbackSoundMonitor];
    NSURL *fileUrl = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:@"yaya_netface_mictest.m4a"]];
    [[NSFileManager defaultManager] removeItemAtURL:fileUrl error:nil];
    NSDictionary *settings = @{
      AVFormatIDKey: @(kAudioFormatMPEG4AAC),
      AVSampleRateKey: @(24000.0),
      AVNumberOfChannelsKey: @(1),
      AVEncoderAudioQualityKey: @(AVAudioQualityMedium),
    };
    NSError *err = nil;
    AVAudioRecorder *recorder = [[AVAudioRecorder alloc] initWithURL:fileUrl settings:settings error:&err];
    if (!recorder || err) return;
    recorder.meteringEnabled = YES;
    if (![recorder record]) return;
    self->_micTestFileUrl = fileUrl;
    self->_levelRecorder = recorder;
    NSTimeInterval interval = MAX(0.05, MIN(0.5, (double)intervalMs / 1000.0));
    __weak NetfaceRtc *weakSelf = self;
    self->_levelTimer = [NSTimer scheduledTimerWithTimeInterval:interval
                                                        repeats:YES
                                                          block:^(__unused NSTimer *timer) {
      NetfaceRtc *strongSelf = weakSelf;
      if (!strongSelf || !strongSelf->_levelRecorder) return;
      if (strongSelf->_micMuted) {
        [strongSelf emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(0) }];
        return;
      }
      [strongSelf->_levelRecorder updateMeters];
      float power = [strongSelf->_levelRecorder averagePowerForChannel:0];
      float norm = (power + 60.0f) / 60.0f;
      if (norm < 0.0f) norm = 0.0f;
      if (norm > 1.0f) norm = 1.0f;
      double level = round((double)(powf(norm, 1.35f) * 100.0f));
      [strongSelf emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(level) }];
    }];
  });
}

RCT_EXPORT_METHOD(stopSoundLevelMonitor) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopFallbackSoundMonitor];
  });
}

RCT_EXPORT_METHOD(playMicTestRecording:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopFallbackSoundMonitor];
    [self stopFallbackMicPlayback];
    NSURL *fileUrl = self->_micTestFileUrl;
    if (!fileUrl || ![[NSFileManager defaultManager] fileExistsAtPath:fileUrl.path]) {
      resolve(@(NO));
      return;
    }
    AVAudioSession *session = [AVAudioSession sharedInstance];
    AVAudioSessionPortOverride portOverride =
        self->_speakerRouteOn ? AVAudioSessionPortOverrideSpeaker : AVAudioSessionPortOverrideNone;
    [session overrideOutputAudioPort:portOverride error:nil];
    NSError *err = nil;
    AVAudioPlayer *player = [[AVAudioPlayer alloc] initWithContentsOfURL:fileUrl error:&err];
    if (!player || err || player.duration < 0.08) {
      resolve(@(NO));
      return;
    }
    player.delegate = self;
    player.meteringEnabled = YES;
    [player prepareToPlay];
    if (![player play]) {
      resolve(@(NO));
      return;
    }
    self->_playbackPlayer = player;
    [self emitFallbackEvent:@"NetfaceRtc:micPlaybackState" body:@{ @"playing": @(YES) }];
    __weak NetfaceRtc *weakSelf = self;
    self->_playbackTimer = [NSTimer scheduledTimerWithTimeInterval:0.08
                                                           repeats:YES
                                                             block:^(__unused NSTimer *timer) {
      NetfaceRtc *strongSelf = weakSelf;
      if (!strongSelf || !strongSelf->_playbackPlayer || !strongSelf->_playbackPlayer.isPlaying) return;
      [strongSelf->_playbackPlayer updateMeters];
      float power = [strongSelf->_playbackPlayer averagePowerForChannel:0];
      float norm = MAX(0.0f, MIN(1.0f, (power + 55.0f) / 55.0f));
      double level = round((double)(powf(norm, 1.3f) * 100.0f));
      [strongSelf emitFallbackEvent:@"NetfaceRtc:capturedSoundLevel" body:@{ @"soundLevel": @(level) }];
    }];
    resolve(@(YES));
  });
}

RCT_EXPORT_METHOD(stopMicTestPlayback) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopFallbackMicPlayback];
  });
}

RCT_EXPORT_METHOD(setKeepScreenOn:(BOOL)enable) {
  dispatch_async(dispatch_get_main_queue(), ^{
    [UIApplication sharedApplication].idleTimerDisabled = enable;
  });
}
@end
#endif
