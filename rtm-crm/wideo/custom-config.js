// Polkrys / RTM – ustawienia rozmów (Jitsi dopisuje ten plik na końcu config.js przy każdym starcie)
// Całość działa na własnym serwerze: bez rozmów bezpośrednich (P2P), bez zewnętrznych serwerów STUN i usług.
config.defaultLanguage = 'pl';
config.p2p = Object.assign({}, config.p2p, { enabled: false, stunServers: [] });
config.disableThirdPartyRequests = true;
config.analytics = { disabled: true };
config.giphy = { enabled: false };
config.feedbackPercentage = 0;
config.prejoinConfig = { enabled: false };
config.welcomePage = { disabled: true };
config.hideConferenceSubject = true;
config.hideParticipantsStats = true;
config.disableInviteFunctions = true;
config.readOnlyName = true;
config.disableProfile = true;
config.disableSelfView = false;
config.disableFilmstripAutohiding = true;
config.disable1On1Mode = false;
config.securityUi = { hideLobbyButton: true, disableLobbyPassword: true };
config.breakoutRooms = { hideAddRoomButton: true, hideAutoAssignButton: true, hideJoinRoomButton: true };
// Tylko potrzebne przyciski (rozmowę kończy czerwony przycisk „Zakończ” na pasku okna w CRM-ie)
config.toolbarButtons = ['microphone', 'camera', 'desktop', 'select-background', 'toggle-camera', 'tileview', 'chat', 'raisehand', 'participants-pane', 'videoquality', 'settings', 'fullscreen'];

// Jakość obrazu: HD 720p / 30 kl./s, wyższe przepływności niż domyślne (serwer i łącze VPS to udźwigną przy kilku osobach)
config.resolution = 720;
config.constraints = { video: { height: { ideal: 720, max: 720, min: 240 }, width: { ideal: 1280, max: 1280, min: 320 }, frameRate: { ideal: 30, max: 30 } } };
config.videoQuality = Object.assign({}, config.videoQuality, {
  maxBitratesVideo: {
    H264: { low: 250000, standard: 700000, high: 2500000, ssHigh: 2500000 },
    VP8: { low: 250000, standard: 700000, high: 2500000, ssHigh: 2500000 },
    VP9: { low: 150000, standard: 500000, high: 2000000, ssHigh: 2000000 },
    AV1: { low: 150000, standard: 500000, high: 2000000, ssHigh: 2000000 },
  },
  minHeightForQualityLvl: { 360: 'standard', 720: 'high' },
});
config.maxFullResolutionParticipants = -1;
config.channelLastN = -1;
config.desktopSharingFrameRate = { min: 5, max: 30 };
