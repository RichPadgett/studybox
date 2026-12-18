import { RaspberryPiOledDisplay } from "@studybox/oled";

const display = new RaspberryPiOledDisplay(
  () => ({ status: "idle", title: "Test", moderationMode: "moderated", participants: [], lobbyRequests: [], waitingRoom: [], raisedHands: [] }),
  () => ({ status: "idle", elapsedSeconds: 0, recordings: [] }),
  () => ({ cpuPercent: 0, ssdPercent: 0, wifiConnected: true, temperatureC: 0 }),
  () => ({ mode: "rsync", target: "test", bundles: [], pendingCount: 0, failedCount: 0, uploadingCount: 0, lastEvent: "OLED TEST" })
);
await display.showPage("system");
console.log("OLED_TEST_RENDER_OK");
