const { defineConfig } = require('@playwright/test');

const PORT = process.env.PORT || 8123;

module.exports = defineConfig({
    testDir: './specs',
    fullyParallel: true, // every test makes its own account, so they can't touch each other's data
    workers: process.env.CI ? 4 : undefined,
    forbidOnly: !!process.env.CI,
    retries: 0, // a check that only passes sometimes should be seen, not hidden
    timeout: 30000,
    reporter: process.env.CI ? [['list'], ['github']] : 'list',
    use: {
        baseURL: `http://localhost:${PORT}`,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
        locale: 'en-US',
        timezoneId: 'America/New_York',
        serviceWorkers: 'block',
        actionTimeout: 8000,
        screenshot: 'only-on-failure',
    },
    // The app's own files, exactly as they are in the repo.
    webServer: {
        command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory ..`,
        url: `http://localhost:${PORT}/index.html`,
        reuseExistingServer: !process.env.CI,
        stdout: 'ignore',
        stderr: 'ignore',
    },
});
