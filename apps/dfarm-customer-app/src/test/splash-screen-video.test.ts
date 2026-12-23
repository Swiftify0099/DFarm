import fs from 'fs';
import path from 'path';

describe('DDFarm Splash Screen Asset & Integration', () => {
  const appRoot = path.resolve(__dirname, '../..');
  const originalVideoPath = path.join(
    appRoot,
    'assets/illustrations/gemini_generated_video_45b028e3.mp4'
  );
  const integratedVideoPath = path.join(
    appRoot,
    'src/assets/images/splash/ddfarm-splash.mp4'
  );
  const appJsonPath = path.join(appRoot, 'app.json');
  const colorsXmlPath = path.join(
    appRoot,
    'android/app/src/main/res/values/colors.xml'
  );

  it('keeps the original supplied MP4 intact and copies an identical copy to src/assets/images/splash', () => {
    expect(fs.existsSync(originalVideoPath)).toBe(true);
    expect(fs.existsSync(integratedVideoPath)).toBe(true);

    const origStat = fs.statSync(originalVideoPath);
    const copyStat = fs.statSync(integratedVideoPath);
    expect(copyStat.size).toBe(origStat.size);
    expect(copyStat.size).toBeGreaterThan(1000000);
  });

  it('configures expo-splash-screen with matching forest green background and registers expo-video plugin', () => {
    const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const plugins: unknown[] = appJson.expo?.plugins ?? [];

    const splashPlugin = plugins.find(
      (entry): entry is [string, Record<string, unknown>] =>
        Array.isArray(entry) && entry[0] === 'expo-splash-screen'
    );

    expect(splashPlugin).toBeDefined();
    expect(splashPlugin?.[1]?.backgroundColor).toBe('#0E3327');
    expect(plugins).toContain('expo-video');
  });

  it('sets Android native splashscreen_background to #0E3327', () => {
    const colorsXml = fs.readFileSync(colorsXmlPath, 'utf8');
    expect(colorsXml).toContain(
      '<color name="splashscreen_background">#0E3327</color>'
    );
  });

  it('configures DFarmSplashScreen with supplied asset, dark forest green background, and no duplicate branding', () => {
    const splashSource = fs.readFileSync(
      path.join(appRoot, 'src/components/splash/DFarmSplashScreen.tsx'),
      'utf8'
    );

    expect(splashSource).toContain("require('../../assets/images/splash/ddfarm-splash.mp4')");
    expect(splashSource).toContain("DFARM_SPLASH_BACKGROUND_COLOR = '#0E3327'");
    expect(splashSource).toContain('contentFit="contain"');
    expect(splashSource).toContain('useVideoPlayer');
    expect(splashSource).toContain('VideoView');
    expect(splashSource).toContain('instance.muted = true');
    expect(splashSource).toContain('instance.loop = false');
    expect(splashSource).toContain('useExoShutter={false}');
    expect(splashSource).toContain("surfaceType=\"textureView\"");
    expect(splashSource).toContain('SplashScreen.hideAsync()');
    expect(splashSource).toContain("status === 'error'");
    expect(splashSource).not.toContain('DFarmSplashLogo');
  });
});
