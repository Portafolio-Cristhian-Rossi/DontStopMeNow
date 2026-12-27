import { describe, expect, it } from 'vitest';
import { LATEST_RELEASE_API, RELEASES_PAGE, checkAppUpdate } from '../src/core/appUpdate.ts';
import { fakeFetch } from './helpers.ts';

const APK = 'https://github.com/x/releases/download/v0.6.0/DontStopMeNow-android.apk';
const release = (tag: string, assets: { name: string; browser_download_url: string }[]) => ({
  status: 200,
  body: { tag_name: tag, assets },
});

describe('checkAppUpdate', () => {
  it('avisa si hay una versión nueva con APK, y da el enlace directo para bajarlo', async () => {
    const fetch = fakeFetch({
      [`GET ${LATEST_RELEASE_API}`]: release('v0.6.0', [
        { name: 'DontStopMeNow-Setup-0.6.0.exe', browser_download_url: 'https://x/setup.exe' },
        { name: 'DontStopMeNow-android.apk', browser_download_url: APK },
      ]),
    });
    expect(await checkAppUpdate({ fetch, installed: '0.5.0' })).toEqual({
      latest: '0.6.0',
      newer: true,
      downloadUrl: APK,
    });
  });

  it('con la misma versión está al día (el botón igual baja el APK)', async () => {
    const fetch = fakeFetch({
      [`GET ${LATEST_RELEASE_API}`]: release('v0.5.0', [
        { name: 'DontStopMeNow-android.apk', browser_download_url: APK },
      ]),
    });
    expect(await checkAppUpdate({ fetch, installed: '0.5.0' })).toMatchObject({
      latest: '0.5.0',
      newer: false,
      downloadUrl: APK,
    });
  });

  it('una versión sin APK no cuenta como nueva para el celular y lleva a la página de versiones', async () => {
    const fetch = fakeFetch({
      [`GET ${LATEST_RELEASE_API}`]: release('v0.6.0', [
        { name: 'DontStopMeNow-Setup-0.6.0.exe', browser_download_url: 'https://x/setup.exe' },
      ]),
    });
    expect(await checkAppUpdate({ fetch, installed: '0.5.0' })).toEqual({
      latest: '0.6.0',
      newer: false,
      downloadUrl: RELEASES_PAGE,
    });
  });

  it('sin internet o con una respuesta rara no se sabe (null), sin romper', async () => {
    expect(await checkAppUpdate({ fetch: fakeFetch({}), installed: '0.5.0' })).toBeNull();
    const limited = fakeFetch({ [`GET ${LATEST_RELEASE_API}`]: { status: 403, body: {} } });
    expect(await checkAppUpdate({ fetch: limited, installed: '0.5.0' })).toBeNull();
    const weird = fakeFetch({ [`GET ${LATEST_RELEASE_API}`]: release('nightly', []) });
    expect(await checkAppUpdate({ fetch: weird, installed: '0.5.0' })).toBeNull();
  });
});
