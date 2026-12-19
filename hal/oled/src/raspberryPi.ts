import { closeSync, openSync, writeFileSync } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import type { BackupSyncState, MeetingState, OledDisplay, OledPage, OledPageId, PodcastState, SystemMetrics, WatchdogStatus, ZoomCloudRecordingStatus, ZoomRuntimeStatus } from "@studybox/shared";
import { MockOledDisplay } from "./mock.js";

/** Columns hidden by the enclosure on the left edge; nothing is drawn left of this. */
const LEFT_MARGIN = 5;

export class RaspberryPiOledDisplay implements OledDisplay {
  private readonly pages: MockOledDisplay;
  private readonly spiDevice = process.env.STUDYBOX_OLED_SPI_DEVICE ?? "/dev/spidev0.0";
  private readonly gpioChip = process.env.STUDYBOX_GPIO_CHIP ?? "gpiochip4";
  private readonly dcGpio = String(Number(process.env.STUDYBOX_OLED_DC_GPIO ?? 25));
  private readonly rstGpio = String(Number(process.env.STUDYBOX_OLED_RST_GPIO ?? 27));
  private readonly fd = openSync(this.spiDevice, "w");
  private initialized = false;
  private dcHolder?: ChildProcess;
  private rstHolder?: ChildProcess;
  private lastRenderedPage?: OledPage;
  private lastRenderedFrameSignature?: string;
  private renderQueue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    getMeeting: () => MeetingState,
    getPodcast: () => PodcastState,
    getMetrics: () => SystemMetrics,
    getBackup?: () => BackupSyncState,
    getZoom?: () => ZoomRuntimeStatus,
    getCloud?: () => ZoomCloudRecordingStatus,
    getWatchdog?: () => WatchdogStatus
  ) {
    this.pages = new MockOledDisplay(getMeeting, getPodcast, getMetrics, getBackup, getZoom, getCloud, getWatchdog);
    process.once("beforeExit", () => this.close());
    process.once("exit", () => this.close());
    process.once("uncaughtException", (error) => {
      this.close();
      throw error;
    });
    process.once("SIGINT", () => {
      this.close();
      process.exit(130);
    });
    process.once("SIGTERM", () => {
      this.close();
      process.exit(143);
    });
  }

  getPages(): OledPage[] {
    return this.pages.getPages();
  }

  getCurrentPage(): OledPage {
    return this.pages.getCurrentPage();
  }

  async showWatchdogStatus(): Promise<void> {
    await this.render({ id: "system", title: "WATCHDOG LIVE", lines: ["WATCHDOG", "LIVE"] });
  }

  async showPage(pageId: OledPageId): Promise<OledPage> {
    const page = await this.pages.showPage(pageId);
    this.scheduleRender(page);
    return page;
  }

  async nextPage(): Promise<OledPage> {
    const page = await this.pages.nextPage();
    this.scheduleRender(page);
    return page;
  }

  private scheduleRender(page: OledPage): void {
    setTimeout(() => {
      void this.render(page).catch((error: unknown) => {
        console.error(`StudyBox OLED scheduled render failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }, 50).unref();
  }

  async render(page: OledPage): Promise<void> {
    const operation = this.renderQueue.then(async () => {
      const frame = this.createFrame(page);
      const signature = frameSignature(frame);
      if (signature !== this.lastRenderedFrameSignature && !this.closed) {
        try {
          await this.renderFrame(frame);
        } catch (error) {
          // gpioset can briefly report a busy line when a previous frame is
          // finishing. Keep the display alive and retry within the queue.
          await wait(100);
          try {
            await this.renderFrame(frame);
          } catch (retryError) {
            console.error(`StudyBox OLED render failed; will retry on the next update: ${retryError instanceof Error ? retryError.message : String(retryError)}`);
            return;
          }
        }
        this.initialized = true;
        this.lastRenderedFrameSignature = signature;
      }
      this.lastRenderedPage = page;
    });
    this.renderQueue = operation.catch((error: unknown) => {
      console.error(`StudyBox OLED render queue failed: ${error instanceof Error ? error.message : String(error)}`);
    });
    await this.renderQueue;
  }

  getRenderedPage(): OledPage | undefined {
    return this.lastRenderedPage;
  }

  private init(): void {
    if (this.initialized) return;

    this.reset();

    this.command(
      0xae,
      0xd5, 0x80,
      0xa8, 0x3f,
      0xd3, 0x00,
      0x40,
      0x8d, 0x14,
      0x20, 0x02,
      // Rotate the panel 180 degrees for the inverted Pelican-case mounting.
      0xa0,
      0xc0,
      0xda, 0x12,
      0x81, 0xcf,
      0xd9, 0xf1,
      0xdb, 0x40,
      0xa4,
      0xa6,
      0xaf
    );
    this.initialized = true;
  }

  private reset(): void {
    this.setRst(1);
    sleep(50);
    this.setRst(0);
    sleep(150);
    this.setRst(1);
    sleep(150);
  }

  private createFrame(page: OledPage): number[][] {
    const frame = Array.from({ length: 8 }, () => new Array(128).fill(0));
    if (page.title === "WATCHDOG LIVE") {
      this.drawWatchdog(frame, 47, 2);
      this.drawTextToFrame(frame, 37, 5, "WATCHDOG");
      this.drawTextToFrame(frame, 55, 7, "LIVE");
      return rotateFrame180(frame);
    }
    if (page.title === "WATCHDOG") {
      if (page.lines[0] === "SYSTEMS GOOD") {
        this.drawWatchdog(frame, 48, 4);
        this.drawTextToFrame(frame, 28, 6, "SYSTEMS GOOD");
      } else {
        this.drawTextToFrame(frame, 34, 0, "SYSTEM ISSUE");
        page.lines.slice(1, 6).forEach((line, index) => {
          this.drawTextToFrame(frame, 0, index + 2, line);
        });
      }
      return rotateFrame180(frame);
    }
    if (page.id === "wifiSetup" && page.title.startsWith("WIFI STEP")) {
      // Step 1: QR joins the hotspot. Steps 2-3: QR opens the setup page.
      this.drawQr(frame, page.title === "WIFI STEP 1" ? WIFI_SETUP_QR : SETUP_PAGE_QR);
      this.drawTextToFrame(frame, 66 + LEFT_MARGIN, 0, `STEP ${page.title.slice(-1)}`);
      this.drawTextToFrame(frame, 66 + LEFT_MARGIN, 2, page.lines[0] ?? "");
      this.drawTextToFrame(frame, 66 + LEFT_MARGIN, 3, page.lines[1] ?? "");
      if (page.lines[2]) this.drawTextToFrame(frame, 66 + LEFT_MARGIN, 6, page.lines[2]);
      return rotateFrame180(frame);
    }
    if (page.id === "wifiSetup" && page.title === "WIFI SEARCHING") {
      const center = (text: string, row: number) => this.drawTextToFrame(frame, Math.max(0, Math.floor((128 - Math.min(text.length, 18) * 6) / 2)), row, text);
      center("SEARCHING FOR WIFI", 1);
      center(page.lines[0] ? "TRYING" : "LOOKING FOR", 3);
      center(page.lines[0] || "SAVED NETWORKS", 5);
      return rotateFrame180(frame);
    }
    if (page.id === "wifiSetup" && (page.title === "WIFI CONNECTING" || page.title === "WIFI DONE")) {
      const center = (text: string, row: number) => this.drawTextToFrame(frame, Math.max(0, Math.floor((128 - Math.min(text.length, 18) * 6) / 2)), row, text);
      center(page.title === "WIFI DONE" ? "WIFI CONNECTED" : "CONNECTING TO", 2);
      center(page.lines[0] ?? "", 4);
      if (page.title === "WIFI CONNECTING") center("PLEASE WAIT", 6);
      return rotateFrame180(frame);
    }
    if (page.id === "screensaver") {
      if (page.lines[0] === "logo") {
        const label = "STUDYBOX";
        this.drawTextToFrame(frame, Math.floor((128 - label.length * 6) / 2), 0, label);
        this.drawLogo(frame, 54, 22, 1);
      } else {
        ["CHURCH", "OF", "THE", "WORD"].forEach((line, index) => {
          const width = line.length * 6;
          this.drawTextToFrame(frame, Math.max(0, Math.floor((128 - width) / 2)), index + 1, line);
        });
      }
      return rotateFrame180(frame);
    }
    const centeredTitle = page.id === "meeting" || page.id === "system";
    const titleWidth = page.title.toUpperCase().slice(0, 18).length * 6;
    this.drawTextToFrame(frame, centeredTitle ? Math.max(0, Math.floor((128 - titleWidth) / 2)) : 0, 0, page.title);
    page.lines.slice(0, 5).forEach((line, index) => {
      const centered = (page.id === "home" || page.id === "system") && index === 0;
      const width = line.toUpperCase().slice(0, 18).length * 6;
      const homeRows = [1, 3, 4, 5, 6];
      const systemRows = [1, 3, 4, 5, 6];
      // Study Status: statuses on rows 2-4, "N JOINED" on the bottom row.
      const meetingRows = [2, 3, 4, 5, 7];
      const row = page.id === "home" ? homeRows[index] : page.id === "system" ? systemRows[index] : page.id === "meeting" ? meetingRows[index] : index + 2;
      this.drawTextToFrame(frame, centered ? Math.max(0, Math.floor((128 - width) / 2) - 1) : 0, row, line);
    });
    if (page.id === "system") {
      this.drawLogo(frame, 54, 40);
    }
    return rotateFrame180(frame);
  }

  private drawTextToFrame(frame: number[][], x: number, page: number, text: string): void {
    let cursor = Math.max(x, LEFT_MARGIN); // the case hides the first few columns
    for (const char of text.toUpperCase().slice(0, 18)) {
      const glyph = font[char] ?? font[" "];
      for (const column of [...glyph, 0x00]) {
        if (cursor >= 128) {
          return;
        }
        frame[page][cursor] = column;
        cursor += 1;
      }
    }
  }

  private drawLogo(frame: number[][], x: number, y: number, scale = 1): void {
    PI_LOGO_BITMAP.forEach((row, rowIndex) => {
      [...row].forEach((pixel, columnIndex) => {
        if (pixel !== "#") return;
        for (let offsetY = 0; offsetY < scale; offsetY += 1) {
          for (let offsetX = 0; offsetX < scale; offsetX += 1) {
            const pixelX = x + columnIndex * scale + offsetX;
            const pixelY = y + rowIndex * scale + offsetY;
            const page = Math.floor(pixelY / 8);
            if (page >= frame.length || pixelX >= 128) continue;
            frame[page][pixelX] |= 1 << (pixelY % 8);
          }
        }
      });
    });
  }

  /**
   * Draws a QR code on the left 64x64 pixels: lit background
   * (the quiet zone) with dark modules, 2 pixels per module.
   */
  private drawQr(frame: number[][], bitmap: readonly string[]): void {
    const scale = 2;
    const offset = Math.floor((64 - bitmap.length * scale) / 2); // QR is drawn LEFT_MARGIN px further right
    for (let y = 0; y < 64; y += 1) {
      for (let x = 0; x < 64; x += 1) {
        const row = bitmap[Math.floor((y - offset) / scale)];
        const dark = y >= offset && x >= offset && row?.[Math.floor((x - offset) / scale)] === "#";
        if (!dark) frame[Math.floor(y / 8)][x + LEFT_MARGIN] |= 1 << (y % 8);
      }
    }
  }

  private drawWatchdog(frame: number[][], x: number, y: number): void {
    WATCHDOG_BITMAP.forEach((row, rowIndex) => {
      [...row].forEach((pixel, columnIndex) => {
        if (pixel !== "#") return;
        const pixelX = x + columnIndex;
        const pixelY = y + rowIndex;
        if (pixelX < 0 || pixelX >= 128 || pixelY < 0 || pixelY >= 64) return;
        frame[Math.floor(pixelY / 8)][pixelX] |= 1 << (pixelY % 8);
      });
    });
  }

  private async renderFrame(frame: number[][]): Promise<void> {
    this.release(this.rstHolder);
    this.rstHolder = undefined;

    try {
      await new Promise<void>((resolve, reject) => {
        const renderer = spawn("python3", ["-c", pythonSsd1309Renderer], {
          stdio: ["pipe", "ignore", "pipe"]
        });
        let stderr = "";
        renderer.stderr?.on("data", (chunk: Buffer) => {
          stderr += chunk.toString("utf8");
        });
        renderer.once("error", reject);
        renderer.once("close", (code) => {
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(stderr.trim() || `OLED renderer exited with status ${code ?? "unknown"}`));
          }
        });
        renderer.stdin.end(JSON.stringify({
          spiDevice: this.spiDevice,
          gpioChip: this.gpioChip,
          dcGpio: this.dcGpio,
          rstGpio: this.rstGpio,
          initialize: !this.initialized,
          frame
        }));
      });
    } finally {
      // Keep reset actively high between frames, especially across long ribbon cables.
      this.setRst(1);
    }
  }

  private clear(): void {
    for (let page = 0; page < 8; page += 1) {
      this.setCursor(0, page);
      this.data(new Array(128).fill(0));
    }
  }

  private setCursor(x: number, page: number): void {
    this.command(0xb0 + page, 0x00 + (x & 0x0f), 0x10 + ((x >> 4) & 0x0f));
  }

  private drawText(x: number, page: number, text: string): void {
    this.setCursor(x, page);
    const output: number[] = [];
    for (const char of text.toUpperCase().slice(0, 21)) {
      const glyph = font[char] ?? font[" "];
      output.push(...glyph, 0x00);
    }
    this.data(output);
  }

  private command(...bytes: number[]): void {
    this.setDc(0);
    this.spiWrite(bytes);
  }

  private data(bytes: number[]): void {
    this.setDc(1);
    this.spiWrite(bytes);
  }

  private spiWrite(bytes: number[]): void {
    writeFileSync(this.fd, Buffer.from(bytes));
  }

  private setDc(value: number): void {
    this.release(this.dcHolder);
    this.dcHolder = this.holdGpio(this.dcGpio, value);
  }

  private setRst(value: number): void {
    this.release(this.rstHolder);
    this.rstHolder = this.holdGpio(this.rstGpio, value);
  }

  private holdGpio(gpio: string, value: number): ChildProcess {
    const child = spawn("gpioset", ["--mode=signal", this.gpioChip, `${gpio}=${value ? 1 : 0}`], {
      stdio: "ignore"
    });
    child.once("error", (error) => {
      console.error(`StudyBox OLED GPIO ${gpio} failed: ${error.message}`);
    });
    sleep(30);
    return child;
  }

  private release(child: ChildProcess | undefined): void {
    if (child && !child.killed && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      sleep(15);
    }
  }

  private releaseAll(): void {
    this.release(this.dcHolder);
    this.release(this.rstHolder);
    this.dcHolder = undefined;
    this.rstHolder = undefined;
  }

  private close(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;
    this.releaseAll();
    closeSync(this.fd);
  }
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function frameSignature(frame: number[][]): string {
  return frame.map((row) => Buffer.from(row).toString("base64")).join(".");
}

function rotateFrame180(frame: number[][]): number[][] {
  const rotated = Array.from({ length: frame.length }, () => new Array(128).fill(0));
  for (let page = 0; page < frame.length; page += 1) {
    for (let column = 0; column < 128; column += 1) {
      for (let bit = 0; bit < 8; bit += 1) {
        if ((frame[page][column] & (1 << bit)) === 0) continue;
        const pixelX = 127 - column;
        const pixelY = 63 - (page * 8 + bit);
        rotated[Math.floor(pixelY / 8)][pixelX] |= 1 << (pixelY % 8);
      }
    }
  }
  return rotated;
}

const PI_LOGO_BITMAP = [
  "..######.....#####..",
  ".########..########.",
  ".#########.###.####.",
  "..#####.#..#.#####..",
  "...#####....#####...",
  ".........##.........",
  "...###.######.###...",
  "..###...#####..###..",
  "..#..###....###..#..",
  "....#####..#####....",
  "##.#######.######.##",
  "##.######..######.##",
  "##..####....####..##",
  ".#......#####....#..",
  "..###..######..####.",
  "..####.######.#####.",
  "..####..####..####..",
  "....##........###...",
  ".......######.......",
  "........####........"
] as const;

// QR code for "WIFI:T:WPA;S:StudyBox-Setup;P:StudyBoxSetup!26;;" (version 3, error correction L).
// Phone cameras join the setup hotspot from it. Regenerate it if
// STUDYBOX_SETUP_SSID or STUDYBOX_SETUP_PASSWORD change, e.g. with the
// "qrcode" npm package: QRCode.create(payload, { errorCorrectionLevel: "L" }).
const WIFI_SETUP_QR = [
  "#######.#....##....#..#######",
  "#.....#.#..###.###.##.#.....#",
  "#.###.#.##..#.#..####.#.###.#",
  "#.###.#.###.##.#.##.#.#.###.#",
  "#.###.#..##.##.##.#.#.#.###.#",
  "#.....#.###....#.#.#..#.....#",
  "#######.#.#.#.#.#.#.#.#######",
  "..........##.....##.#........",
  "##..###...#.##.....#...#.####",
  "#..#.........#.#...#.##.#.###",
  ".##.#.#####..####.##..#...#..",
  "#.#....###..#.##.###.....#...",
  ".##...#.#..###..#.####......#",
  "..##...####.###...###.......#",
  "#...#.####.#.##....##.#.#.#.#",
  ".####..#.#.#..#...###..#.##.#",
  "..##.###.##..#...###.#.#.#.#.",
  "#..##......###..#....#..#.#.#",
  "..#.######..########..#....##",
  "..##...####...#..#####...#...",
  "##..#.##.....##.#.########..#",
  "........##.####.#.###...#..#.",
  "#######..#..##.#...##.#.###.#",
  "#.....#.###.......#.#...##..#",
  "#.###.#.#...###..###########.",
  "#.###.#..###.#..#.####.#.##..",
  "#.###.#...####.#.###.####.###",
  "#.....#.##....#..###..#.##.#.",
  "#######.#.#.#.#.####.##.##..."
] as const;

// QR code for "http://10.42.0.1:5173/setup" (version 2, error correction M):
// opens the setup page once the phone is on the hotspot.
const SETUP_PAGE_QR = [
  "#######.##.##.#...#######",
  "#.....#.#.##.###..#.....#",
  "#.###.#..#.#.#..#.#.###.#",
  "#.###.#.#.....##..#.###.#",
  "#.###.#.....#.##..#.###.#",
  "#.....#....###.#..#.....#",
  "#######.#.#.#.#.#.#######",
  "........###...#..........",
  "#.##.###...#.##.#.#..#.##",
  ".#...#.#...##.###...#..#.",
  "##.##.##..##.#...##.#....",
  ".###.........##.#..#.##..",
  "..#..###.#####.####...###",
  ".##.#..###.##..##...#...#",
  ".###.##.##.#..##..###.##.",
  "#.#.....####....##...#..#",
  "..#.####........#####.###",
  "........##...##.#...#.#.#",
  "#######.#...#####.#.##.##",
  "#.....#.####...##...#.##.",
  "#.###.#..#...###########.",
  "#.###.#.#.#.#..######...#",
  "#.###.#.#.####.##.##.###.",
  "#.....#....####..#..##...",
  "#######.#.#...##...#.####"
] as const;

const WATCHDOG_BITMAP = [
  "............................",
  "....####............####....",
  "...##...#..........######...",
  "...#..#.##........#######...",
  "..##.##..#........########..",
  "..##.###..#......#########..",
  "..##.###..#......#########..",
  "..##.####.################..",
  "..##.####....#############..",
  "..##.####.....############..",
  "..##.###......############..",
  "...#.###......###########...",
  "...##.#.......###########...",
  "....##........##########....",
  ".....##........########.....",
  ".....#.###......#######.....",
  "....##......####.######.....",
  ".....#......####..#####.....",
  "....##.......##....####.....",
  ".....#......####.....##.....",
  ".....##.############.##.....",
  "......#..##......##..#......",
  "......###..........###......",
  "......#.############.#......",
  ".....##...########...##.....",
  ".....##..............##.....",
  ".....##..............##.....",
  "....##................##....",
  "....#..#...#....#...#..#....",
  "....#.##...######...##.#....",
  "....##.##..######..##.##....",
  "....#..##..##..##..##..#....",
  "....####...######...####....",
  ".....###...######...###.....",
  ".......#####....#####.......",
  "............................"
] as const;

const pythonSsd1309Renderer = String.raw`
import fcntl
import json
import os
import struct
import subprocess
import sys
import time

SPI_IOC_WR_MODE = 0x40016B01
SPI_IOC_WR_BITS_PER_WORD = 0x40016B03
SPI_IOC_WR_MAX_SPEED_HZ = 0x40046B04

payload = json.loads(sys.stdin.read())
spi_device = payload["spiDevice"]
gpio_chip = payload["gpioChip"]
dc_gpio = str(payload["dcGpio"])
rst_gpio = str(payload["rstGpio"])
frame = payload["frame"]
initialize = bool(payload.get("initialize", True))
holders = []

def hold(gpio, value):
    process = subprocess.Popen(
        ["gpioset", "--mode=signal", gpio_chip, f"{gpio}={1 if value else 0}"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
    )
    time.sleep(0.03)
    if process.poll() is not None:
        stderr = process.stderr.read() if process.stderr else ""
        raise RuntimeError(stderr.strip() or f"gpioset failed for GPIO {gpio}")
    holders.append(process)
    return process

def release(process):
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=0.5)
        except subprocess.TimeoutExpired:
            process.kill()
    time.sleep(0.01)

def cleanup():
    for process in holders:
        release(process)

dc_holder = None
rst_holder = None
fd = os.open(spi_device, os.O_WRONLY)

try:
    fcntl.ioctl(fd, SPI_IOC_WR_MODE, struct.pack("B", 0))
    fcntl.ioctl(fd, SPI_IOC_WR_BITS_PER_WORD, struct.pack("B", 8))
    fcntl.ioctl(fd, SPI_IOC_WR_MAX_SPEED_HZ, struct.pack("I", 1000000))

    def set_dc(value):
        global dc_holder
        release(dc_holder)
        dc_holder = hold(dc_gpio, value)

    def set_rst(value):
        global rst_holder
        release(rst_holder)
        rst_holder = hold(rst_gpio, value)

    def command(*values):
        set_dc(0)
        os.write(fd, bytes(values))
        time.sleep(0.005)

    def data(values):
        set_dc(1)
        os.write(fd, bytes(values))
        time.sleep(0.005)

    if initialize:
        set_rst(1)
        time.sleep(0.05)
        set_rst(0)
        time.sleep(0.15)
        set_rst(1)
        time.sleep(0.15)

        command(
            0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40,
            0x8D, 0x14, 0x20, 0x02, 0xA1, 0xC8, 0xDA, 0x12,
            0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF
        )

    for page_index, row in enumerate(frame[:8]):
        command(0xB0 + page_index, 0x00, 0x10)
        data([int(value) & 0xFF for value in row[:128]])
finally:
    cleanup()
    os.close(fd)
`;

const font: Record<string, number[]> = {
  " ": [0, 0, 0, 0, 0],
  "-": [0x08, 0x08, 0x08, 0x08, 0x08],
  ":": [0, 0x36, 0x36, 0, 0],
  "0": [0x3e, 0x51, 0x49, 0x45, 0x3e],
  "1": [0x00, 0x42, 0x7f, 0x40, 0x00],
  "2": [0x42, 0x61, 0x51, 0x49, 0x46],
  "3": [0x21, 0x41, 0x45, 0x4b, 0x31],
  "4": [0x18, 0x14, 0x12, 0x7f, 0x10],
  "5": [0x27, 0x45, 0x45, 0x45, 0x39],
  "6": [0x3c, 0x4a, 0x49, 0x49, 0x30],
  "7": [0x01, 0x71, 0x09, 0x05, 0x03],
  "8": [0x36, 0x49, 0x49, 0x49, 0x36],
  "9": [0x06, 0x49, 0x49, 0x29, 0x1e],
  A: [0x7e, 0x11, 0x11, 0x11, 0x7e],
  B: [0x7f, 0x49, 0x49, 0x49, 0x36],
  C: [0x3e, 0x41, 0x41, 0x41, 0x22],
  D: [0x7f, 0x41, 0x41, 0x22, 0x1c],
  E: [0x7f, 0x49, 0x49, 0x49, 0x41],
  F: [0x7f, 0x09, 0x09, 0x09, 0x01],
  G: [0x3e, 0x41, 0x49, 0x49, 0x7a],
  H: [0x7f, 0x08, 0x08, 0x08, 0x7f],
  I: [0x00, 0x41, 0x7f, 0x41, 0x00],
  J: [0x20, 0x40, 0x41, 0x3f, 0x01],
  K: [0x7f, 0x08, 0x14, 0x22, 0x41],
  L: [0x7f, 0x40, 0x40, 0x40, 0x40],
  M: [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  N: [0x7f, 0x04, 0x08, 0x10, 0x7f],
  O: [0x3e, 0x41, 0x41, 0x41, 0x3e],
  P: [0x7f, 0x09, 0x09, 0x09, 0x06],
  Q: [0x3e, 0x41, 0x51, 0x21, 0x5e],
  R: [0x7f, 0x09, 0x19, 0x29, 0x46],
  S: [0x46, 0x49, 0x49, 0x49, 0x31],
  T: [0x01, 0x01, 0x7f, 0x01, 0x01],
  U: [0x3f, 0x40, 0x40, 0x40, 0x3f],
  V: [0x1f, 0x20, 0x40, 0x20, 0x1f],
  W: [0x3f, 0x40, 0x38, 0x40, 0x3f],
  X: [0x63, 0x14, 0x08, 0x14, 0x63],
  Y: [0x07, 0x08, 0x70, 0x08, 0x07],
  Z: [0x61, 0x51, 0x49, 0x45, 0x43]
};
