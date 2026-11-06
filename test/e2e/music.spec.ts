import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

function sampleWav(): Buffer {
  const sampleRate = 8000;
  const dataSize = sampleRate * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM，单声道，8 位采样
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataSize, 40);
  wav.fill(128, 44);
  return wav;
}

async function startMusic(music: Locator) {
  await expect(music).toHaveJSProperty("paused", true);
  // 通过原生键盘操作验证玩家手势与真实解码，不调用或替换 play()。
  await music.press("Space");
  await expect.poll(() => music.evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
}

test("背景音乐由玩家开启，入席和开局后继续播放，可循环并暂停", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const settings = page.getByRole("button", { name: "应用设置" });
  await settings.click();
  const panel = page.getByRole("group", { name: "背景音乐" });
  const music = page.locator('audio[aria-label="背景音乐"]');
  await expect(panel).toContainText("云流");
  await expect(music).toHaveAttribute("src", "/audio/yunliu.m4a");
  await expect(music).toHaveAttribute("preload", "none");
  await startMusic(music);

  await page.getByLabel("选择音乐文件").setInputFiles({
    name: "sample.wav", mimeType: "audio/wav", buffer: sampleWav(),
  });
  await expect(music).toBeVisible();
  await expect(music).toHaveAttribute("src", /^blob:/);
  await expect(music).toBeInViewport({ ratio: 1 });
  await startMusic(music);
  const original = await music.elementHandle();
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("名号").fill("音律検証");
  await page.getByRole("button", { name: "入席" }).click();
  await page.getByLabel("定员").selectOption("3");
  await page.getByRole("button", { name: "開宴" }).click();
  await page.getByRole("button", { name: "补满房间" }).click();
  await page.getByRole("button", { name: "準備完了" }).click();
  await page.getByRole("button", { name: "開始対局" }).click();
  await expect(page.locator(".table-layout")).toBeVisible();
  await settings.click();

  expect(await music.evaluate((audio, first) => audio === first, original)).toBe(true);
  await expect(music).toHaveJSProperty("paused", false);
  await expect(music).toHaveJSProperty("loop", true);
  await music.evaluate((audio: HTMLAudioElement) => { audio.currentTime = audio.duration - 0.3; });
  await expect.poll(() => music.evaluate((audio: HTMLAudioElement) => audio.currentTime < audio.duration / 2)).toBe(true);
  await music.press("Space");
  await expect(music).toHaveJSProperty("paused", true);
  await page.getByRole("button", { name: "恢复《云流》" }).click();
  await expect(panel).toContainText("云流");
  await expect(music).toHaveAttribute("src", "/audio/yunliu.m4a");
  await startMusic(music);
});
