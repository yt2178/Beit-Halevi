import { decodeBase64ToUtf8, sendPushNotification, putWithShaRetry, encodeToBase64, logEvent, updateGithubAuth, getAppsScriptSecret, getAppsScriptAuth, setAppsScriptSessionToken, uploadFileToDrive, SUB_ADMIN_TOKEN_SENTINEL, setSubAdminSession, clearSubAdminSession, isSubAdminMode, hasAdminPermission, githubApiFetch, parseCSV } from './admin-core.js';
import { jest } from '@jest/globals';

describe('getAppsScriptSecret', () => {
    const originalEnvSecret = process.env.APPS_SCRIPT_SECRET;

    afterEach(() => {
        if (originalEnvSecret !== undefined) {
            process.env.APPS_SCRIPT_SECRET = originalEnvSecret;
        } else {
            delete process.env.APPS_SCRIPT_SECRET;
        }
        delete window.APPS_SCRIPT_SECRET;
        sessionStorage.removeItem('apps_script_secret');
    });

    it('should return process.env.APPS_SCRIPT_SECRET if present', () => {
        process.env.APPS_SCRIPT_SECRET = 'env_secret_123';
        expect(getAppsScriptSecret()).toBe('env_secret_123');
    });

    it('should return window.APPS_SCRIPT_SECRET if env is not set', () => {
        delete process.env.APPS_SCRIPT_SECRET;
        window.APPS_SCRIPT_SECRET = 'window_secret_456';
        expect(getAppsScriptSecret()).toBe('window_secret_456');
    });

    it('should return sessionStorage secret if env and window are not set', () => {
        delete process.env.APPS_SCRIPT_SECRET;
        delete window.APPS_SCRIPT_SECRET;
        sessionStorage.setItem('apps_script_secret', 'session_secret_789');
        expect(getAppsScriptSecret()).toBe('session_secret_789');
    });

    it('should return empty string when no secret is configured in env, window, or session', () => {
        delete process.env.APPS_SCRIPT_SECRET;
        delete window.APPS_SCRIPT_SECRET;
        sessionStorage.removeItem('apps_script_secret');
        expect(getAppsScriptSecret()).toBe('');
    });

    it('should build sessionToken and role auth in getAppsScriptAuth without hardcoded secret', () => {
        setAppsScriptSessionToken('sess_abc');
        updateGithubAuth('ghp_test', 'yt2178');
        const auth = getAppsScriptAuth();
        expect(auth.sessionToken).toBe('sess_abc');
        expect(auth.githubToken).toBe('ghp_test');
        expect(auth.secret).toBeUndefined();
        setAppsScriptSessionToken(null);
        updateGithubAuth(null, null);
    });
});

describe('decodeBase64ToUtf8', () => {
    it('should decode simple ASCII Base64 strings', () => {
        const input = btoa('Hello World');
        const output = decodeBase64ToUtf8(input);
        expect(output).toBe('Hello World');
    });

    it('should decode Base64 encoded UTF-8 strings (Hebrew text)', () => {
        const originalText = 'שלום עולם';
        const encoder = new TextEncoder();
        const bytes = encoder.encode(originalText);
        let binary = '';
        bytes.forEach(b => binary += String.fromCharCode(b));
        const encoded = btoa(binary);

        const output = decodeBase64ToUtf8(encoded);
        expect(output).toBe(originalText);
    });

    it('should decode Base64 encoded UTF-8 strings containing emojis', () => {
        const originalText = 'Hello 🌍';
        const encoder = new TextEncoder();
        const bytes = encoder.encode(originalText);
        let binary = '';
        bytes.forEach(b => binary += String.fromCharCode(b));
        const encoded = btoa(binary);

        const output = decodeBase64ToUtf8(encoded);
        expect(output).toBe(originalText);
    });

    it('should handle empty string input', () => {
        const output = decodeBase64ToUtf8('');
        expect(output).toBe('');
    });
});

describe('encodeToBase64', () => {
    it('should encode simple ASCII strings', () => {
        const input = 'Hello World';
        const expectedOutput = btoa('Hello World');
        const output = encodeToBase64(input);
        expect(output).toBe(expectedOutput);
    });

    it('should encode UTF-8 strings (Hebrew text)', () => {
        const input = 'שלום עולם';
        const encoder = new TextEncoder();
        const bytes = encoder.encode(input);
        let binary = '';
        bytes.forEach(b => binary += String.fromCharCode(b));
        const expectedOutput = btoa(binary);

        const output = encodeToBase64(input);
        expect(output).toBe(expectedOutput);
    });

    it('should encode UTF-8 strings containing emojis', () => {
        const input = 'Hello 🌍';
        const encoder = new TextEncoder();
        const bytes = encoder.encode(input);
        let binary = '';
        bytes.forEach(b => binary += String.fromCharCode(b));
        const expectedOutput = btoa(binary);

        const output = encodeToBase64(input);
        expect(output).toBe(expectedOutput);
    });

    it('should handle empty string input', () => {
        const output = encodeToBase64('');
        expect(output).toBe('');
    });
});

describe('sendPushNotification', () => {
    let mockFetch;
    let mockWarn;
    let mockError;
    let mockLog;

    beforeEach(() => {
        document.body.innerHTML = `
            <input id="site-onesignal-id" value="test-app-id">
            <input id="site-onesignal-rest" value="test-rest-key">
        `;
        window.localStorage.clear();

if (mockFetch) mockFetch.mockClear();
        mockFetch = jest.spyOn(window, 'fetch').mockResolvedValue({
            ok: true,
            text: jest.fn().mockResolvedValue('success'),
            json: jest.fn().mockResolvedValue({ success: true })
        });
        mockWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockError = jest.spyOn(console, 'error').mockImplementation(() => {});
        mockLog = jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('should skip notification and log warning if restKey or appIdStr is missing', async () => {
        document.body.innerHTML = '';

        window.localStorage.removeItem('onesignal_rest_key');

        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: jest.fn().mockResolvedValue({ content: btoa(JSON.stringify({ oneSignalAppId: null })) })
        });

        await sendPushNotification('Test Title', 'Test Message');

        expect(mockWarn).toHaveBeenCalledWith("OneSignal REST Key or App ID differs/missing. Push notification skipped.");
        expect(mockFetch).toHaveBeenCalledTimes(1); // the fallback GitHub fetch
    });

    it('should send notification successfully using localStorage restKey and DOM appId', async () => {
        document.body.innerHTML = '<input id="site-onesignal-id" value="test-app-id">';

        window.localStorage.setItem('onesignal_rest_key', 'local-rest-key');


        await sendPushNotification('Test Title', 'Test Message');

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const fetchArgs = mockFetch.mock.calls[0];
        // בגלל APPS_SCRIPT_URL הקריאה הולכת לשרת Apps Script
        expect(fetchArgs[1].method).toBe("POST");
        const body = JSON.parse(fetchArgs[1].body);
        expect(body.action).toBe("sendPush");
        expect(body.appId).toBe("test-app-id");
        expect(body.title).toBe("Test Title");
        expect(body.message).toBe("Test Message");
        expect(mockLog).toHaveBeenCalledWith("Push notification sent successfully via Apps Script!");
    });

    it('should set isUpdate=true in Apps Script payload for updates', async () => {

        window.localStorage.setItem('onesignal_rest_key', 'local-rest-key');


        await sendPushNotification('Test Title', 'Test Message', true);

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const fetchArgs = mockFetch.mock.calls[0];
        const payload = JSON.parse(fetchArgs[1].body);
        expect(payload.isUpdate).toBe(true);
    });

    it('should fallback to GitHub API for appId if not in DOM', async () => {
        document.body.innerHTML = '<input id="site-onesignal-rest" value="test-rest-key">';

        window.localStorage.setItem('onesignal_rest_key', 'local-rest-key');


        const encodedConfig = btoa(unescape(encodeURIComponent(JSON.stringify({ oneSignalAppId: 'github-app-id' }))));
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: jest.fn().mockResolvedValue({ content: encodedConfig })
        });
        // second fetch: Apps Script
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: jest.fn().mockResolvedValue({ success: true })
        });

        await sendPushNotification('Test Title', 'Test Message');

        expect(mockFetch).toHaveBeenCalledTimes(2);
        const appsScriptArgs = mockFetch.mock.calls[1];
        const payload = JSON.parse(appsScriptArgs[1].body);
        expect(payload.appId).toBe("github-app-id");
    });

    it('should fallback to DOM configRestElement for restKey if not in localStorage', async () => {

        window.localStorage.removeItem('onesignal_rest_key');


        await sendPushNotification('Test Title', 'Test Message');

        expect(mockFetch).toHaveBeenCalledTimes(1);
        const fetchArgs = mockFetch.mock.calls[0];
        const body = JSON.parse(fetchArgs[1].body);
        expect(body.restKey).toBe("test-rest-key");
    });

    it('should log error if Apps Script returns non-ok response', async () => {

        window.localStorage.setItem('onesignal_rest_key', 'local-rest-key');

        mockFetch.mockResolvedValueOnce({
            ok: false,
            json: jest.fn().mockResolvedValue({ error: 'Script Error' })
        });

        await sendPushNotification('Test Title', 'Test Message');

        // Apps Script שולח error ומחזיר early - לא קוראת שוב ישירות
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('should catch and log network errors from Apps Script', async () => {

        window.localStorage.setItem('onesignal_rest_key', 'local-rest-key');

        const networkError = new Error('Network failure');
        mockFetch.mockRejectedValueOnce(networkError);

        await sendPushNotification('Test Title', 'Test Message');

        expect(mockError).toHaveBeenCalledWith("Apps Script push error:", networkError);
    });
});

describe('putWithShaRetry', () => {
    let originalFetch;

    beforeEach(() => {
        originalFetch = window.fetch;
    });

    afterEach(() => {
        window.fetch = originalFetch;
        jest.clearAllMocks();
    });

    it('should succeed on the first try if the response is ok', async () => {
        window.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: jest.fn().mockResolvedValue({ success: true })
        });

        const res = await putWithShaRetry('http://example.com/api', { content: 'test' }, 'dummy_token');
        expect(res.ok).toBe(true);
        expect(window.fetch).toHaveBeenCalledTimes(1);
    });

    it('should retry on 409 conflict, refetch latest content, and succeed', async () => {
        // First PUT fails with 409
        // Refetch GET succeeds, returns new sha
        // Second PUT succeeds

        window.fetch = jest.fn()
            // First PUT (fails)
            .mockResolvedValueOnce({
                ok: false,
                status: 409,
                text: jest.fn().mockResolvedValue('Conflict')
            })
            // Refetch GET (succeeds)
            .mockResolvedValueOnce({
                ok: true,
                json: jest.fn().mockResolvedValue({
                    sha: 'new_sha_123',
                    content: encodeToBase64(JSON.stringify({ some: 'data' }))
                })
            })
            // Second PUT (succeeds)
            .mockResolvedValueOnce({
                ok: true,
                status: 200
            });

        const res = await putWithShaRetry('http://example.com/api', { content: 'test' }, 'dummy_token');
        expect(res.ok).toBe(true);
        expect(window.fetch).toHaveBeenCalledTimes(3);

        // Check if the second PUT request used the new SHA
        const secondPutCall = window.fetch.mock.calls[2];
        const bodyUsed = JSON.parse(secondPutCall[1].body);
        expect(bodyUsed.sha).toBe('new_sha_123');
    });

    it('should apply transformFn correctly when retrying after 409 conflict', async () => {
        const transformFn = jest.fn((latestContent) => {
            return encodeToBase64(JSON.stringify({ ...latestContent, added: 'yes' }));
        });

        window.fetch = jest.fn()
            // First PUT (fails)
            .mockResolvedValueOnce({
                ok: false,
                status: 409,
                text: jest.fn().mockResolvedValue('Conflict')
            })
            // Refetch GET (succeeds)
            .mockResolvedValueOnce({
                ok: true,
                json: jest.fn().mockResolvedValue({
                    sha: 'new_sha_123',
                    content: encodeToBase64(JSON.stringify({ old: 'data' }))
                })
            })
            // Second PUT (succeeds)
            .mockResolvedValueOnce({
                ok: true,
                status: 200
            });

        const res = await putWithShaRetry('http://example.com/api', { content: 'test' }, 'dummy_token', null, 3, transformFn);
        expect(res.ok).toBe(true);
        expect(window.fetch).toHaveBeenCalledTimes(3);
        expect(transformFn).toHaveBeenCalledTimes(1);

        // Check if the second PUT request used the updated content from transformFn
        const secondPutCall = window.fetch.mock.calls[2];
        const bodyUsed = JSON.parse(secondPutCall[1].body);
        expect(bodyUsed.content).toBe(encodeToBase64(JSON.stringify({ old: 'data', added: 'yes' })));
    });

    it('should throw an error if max retries are exceeded (e.g. 500 errors)', async () => {
        window.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 500,
            text: jest.fn().mockResolvedValue('Internal Server Error')
        });

        await expect(putWithShaRetry('http://example.com/api', { content: 'test' }, 'dummy_token', null, 2))
            .rejects
            .toThrow(/GitHub PUT failed: 500 Internal Server Error/);

        // 2 PUT requests + 2 GET refetch requests = 4 calls total
        // Note: admin-core.js tries to refetch on 500 if attempt < maxRetries.
        // Attempt 1: PUT (500) -> GET refetch
        // Attempt 2: PUT (500) -> throws
        expect(window.fetch).toHaveBeenCalledTimes(3);

    });

    it('should fail immediately without retrying on 403 PAT permission error', async () => {
        window.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 403,
            text: jest.fn().mockResolvedValue('{"message":"Resource not accessible by personal access token"}')
        });

        await expect(putWithShaRetry('http://example.com/api', { content: 'test' }, 'dummy_token', null, 3))
            .rejects
            .toThrow(/Resource not accessible by personal access token/);

        expect(window.fetch).toHaveBeenCalledTimes(1);
    });
});

describe('logEvent', () => {
    let originalFetch;

    beforeEach(() => {
        originalFetch = window.fetch;
        updateGithubAuth('dummy_token', 'dummy_user');
    });

    afterEach(() => {
        window.fetch = originalFetch;
        jest.clearAllMocks();
    });

    it('should do nothing if token or username is missing', async () => {
        updateGithubAuth('', '');
        window.fetch = jest.fn();
        await logEvent('action');
        expect(window.fetch).not.toHaveBeenCalled();
    });

    it('should fetch existing history and prepend new event', async () => {
        const existingHistory = [
            { timestamp: '1', user: 'old', action: 'old_action', type: 'general' }
        ];

        window.fetch = jest.fn()
            .mockResolvedValueOnce({
                ok: true,
                json: jest.fn().mockResolvedValue({
                    sha: 'dummy_sha',
                    content: btoa(JSON.stringify(existingHistory))
                })
            })
            .mockResolvedValueOnce({
                ok: true
            });

        await logEvent('new_action', 'special');

        expect(window.fetch).toHaveBeenCalledTimes(2);

        const putCallArgs = window.fetch.mock.calls[1];
        expect(putCallArgs[1].method).toBe('PUT');

        const payload = JSON.parse(putCallArgs[1].body);
        const updatedHistory = JSON.parse(atob(payload.content));

        expect(updatedHistory.length).toBe(2);
        expect(updatedHistory[0].action).toBe('new_action');
        expect(updatedHistory[0].type).toBe('special');
        expect(updatedHistory[1].action).toBe('old_action');
        expect(payload.sha).toBe('dummy_sha');
    });

    it('should cap the history array at 100 items', async () => {
        const existingHistory = Array(100).fill({ timestamp: '1', user: 'old', action: 'old', type: 'general' });

        window.fetch = jest.fn()
            .mockResolvedValueOnce({
                ok: true,
                json: jest.fn().mockResolvedValue({
                    sha: 'dummy_sha',
                    content: btoa(JSON.stringify(existingHistory))
                })
            })
            .mockResolvedValueOnce({
                ok: true
            });

        await logEvent('new_action');

        const putCallArgs = window.fetch.mock.calls[1];
        const payload = JSON.parse(putCallArgs[1].body);
        const updatedHistory = JSON.parse(atob(payload.content));

        expect(updatedHistory.length).toBe(100);
        expect(updatedHistory[0].action).toBe('new_action');
    });

    it('should handle missing existing history file gracefully', async () => {
        window.fetch = jest.fn()
            .mockResolvedValueOnce({
                ok: false,
                status: 404
            })
            .mockResolvedValueOnce({
                ok: true
            });

        await logEvent('first_action');

        const putCallArgs = window.fetch.mock.calls[1];
        const payload = JSON.parse(putCallArgs[1].body);
        const updatedHistory = JSON.parse(atob(payload.content));

        expect(updatedHistory.length).toBe(1);
        expect(updatedHistory[0].action).toBe('first_action');
        expect(payload.sha).toBeUndefined(); // no sha since file didn't exist
    });

    it('should catch and log errors', async () => {
        const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        window.fetch = jest.fn().mockRejectedValue(new Error('Network error'));

        await logEvent('action');

        expect(consoleSpy).toHaveBeenCalledWith('Failed to log event:', expect.any(Error));
        consoleSpy.mockRestore();
    });
});

describe('uploadFileToDrive', () => {
    let originalFileReader;

    beforeEach(() => {
        originalFileReader = global.FileReader;
        global.FileReader = class MockFileReader {
            readAsDataURL() {
                this.result = 'data:image/png;base64,iVBORw0KGgo=';
                if (typeof this.onload === 'function') {
                    this.onload();
                }
            }
        };
    });

    afterEach(() => {
        global.FileReader = originalFileReader;
        jest.restoreAllMocks();
    });

    it('should successfully upload via Apps Script and return fileId', async () => {
        const mockFile = { name: 'test.jpg', type: 'image/jpeg' };
        window.fetch = jest.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, fileId: 'file_12345' })
        });

        const fileId = await uploadFileToDrive(mockFile);
        expect(fileId).toBe('file_12345');
        expect(window.fetch).toHaveBeenCalledTimes(1);
    });

    it('should throw clear error when Apps Script fails and no token is present', async () => {
        const mockFile = { name: 'test.jpg', type: 'image/jpeg' };
        window.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ success: false, error: 'Unauthorized' })
        });

        await expect(uploadFileToDrive(mockFile, null)).rejects.toThrow('Apps Script upload error: Unauthorized');
    });
});

describe('Sub-admin permissions and githubApiFetch proxy', () => {
    afterEach(() => {
        clearSubAdminSession();
        updateGithubAuth(null, null);
        jest.restoreAllMocks();
    });

    it('enforces sub-admin permissions when in sub-admin mode', () => {
        updateGithubAuth(SUB_ADMIN_TOKEN_SENTINEL, 'הרב יאיר');
        setSubAdminSession({ username: 'הרב יאיר', passwordHash: 'abc', permissions: ['news', 'gallery'] });

        expect(isSubAdminMode()).toBe(true);
        expect(hasAdminPermission('news')).toBe(true);
        expect(hasAdminPermission('gallery')).toBe(true);
        expect(hasAdminPermission('site')).toBe(false);
    });

    it('routes githubApiFetch through Apps Script proxy in sub-admin mode', async () => {
        updateGithubAuth(SUB_ADMIN_TOKEN_SENTINEL, 'הרב יאיר');
        setSubAdminSession({ username: 'הרב יאיר', passwordHash: 'abc', permissions: ['news'] });

        window.fetch = jest.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({ success: true, status: 200, body: '{"sha":"s1"}' })
        });

        const res = await githubApiFetch('https://api.github.com/repos/yt2178/yt2178.github.io/contents/data/news.json');
        expect(res.ok).toBe(true);
        expect(await res.json()).toEqual({ sha: 's1' });
        const callBody = JSON.parse(window.fetch.mock.calls[0][1].body);
        expect(callBody.action).toBe('githubProxy');
        expect(callBody.path).toBe('data/news.json');
    });
});

describe('parseCSV', () => {
    it('keeps multi-line quoted messages with commas as a single row', () => {
        const csv = [
            'חותמת זמן,NAME,EMAIL,MESSAGE',
            '"22.11.2026, 10:59:53",בדיקת מערכת,test@example.com,"שורה ראשונה, עם פסיק\nשורה שנייה, עם עוד פסיק, ועוד\nשורה שלישית עם ""מרכאות"""'
        ].join('\r\n');

        const rows = parseCSV(csv);
        expect(rows).toHaveLength(2);
        expect(rows[1][0]).toBe('22.11.2026, 10:59:53');
        expect(rows[1][1]).toBe('בדיקת מערכת');
        expect(rows[1][2]).toBe('test@example.com');
        expect(rows[1][3]).toBe('שורה ראשונה, עם פסיק\nשורה שנייה, עם עוד פסיק, ועוד\nשורה שלישית עם "מרכאות"');
    });
});

