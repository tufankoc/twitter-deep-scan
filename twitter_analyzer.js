/**
 * Twitter Follower Analyzer & Exporter
 * 
 * INSTRUCTIONS:
 * 1. Go to your Twitter/X Followers page (e.g., https://x.com/your_handle/followers).
 * 2. Open the Developer Console (F12 or Right Click -> Inspect -> Console).
 * 3. Paste this entire script into the console and press Enter.
 * 
 * WARNING:
 * - This script automates scrolling. Do not interact with the page while it's running.
 * - Use reasonable limits to avoid rate limiting (e.g., don't try 10,000 at once).
 */

const CONFIG = {
    SCROLL_DELAY: 1500, // Time to wait after scrolling (ms)
    MAX_RETRIES: 5,     // Max retries if no new users found
    // Selectors (These might need updating if X changes their UI)
    SELECTORS: {
        USER_CELL: '[data-testid="UserCell"]',
        USERNAME: '[data-testid="User-Name"]',
        BIO: '[data-testid="UserCell"] div[dir="auto"]',
        // Profile Page Selectors (for deep analysis)
        JOIN_DATE: '[data-testid="UserProfileHeader_Items"] [data-testid="UserJoinDate"]',
        LOCATION: '[data-testid="UserProfileHeader_Items"] [data-testid="UserLocation"]',
    }
};

class ProfileAnalyzer {
    async fetchProfile(username) {
        return new Promise((resolve) => {
            // Open a popup to the 'About' page
            // We use a small window to be less intrusive
            const win = window.open(`https://x.com/${username}/about`, 'analyzer_window', 'width=600,height=800');

            if (!win) {
                console.error("Popup blocked!");
                // Try to find the dashboard and show an error
                const dashboard = document.getElementById('twitter-analyzer-dashboard');
                if (dashboard) {
                    dashboard.innerHTML = `
                        <div style="padding: 20px; text-align: center; color: #ff4444;">
                            <strong>⚠️ POP-UP ENGELLENDİ!</strong><br><br>
                            Lütfen adres çubuğunun sağındaki simgeye tıklayıp<br>
                            <strong>"İzin Ver"</strong> seçeneğini işaretleyin ve tekrar deneyin.
                        </div>
                    `;
                }
                resolve({}); // Return empty if blocked
                return;
            }

            let attempts = 0;
            const maxAttempts = 15; // Reduced to 15 seconds to fail faster

            const interval = setInterval(() => {
                attempts++;
                try {
                    // Check if window is closed by user
                    if (win.closed) {
                        clearInterval(interval);
                        resolve({ error: 'closed' });
                        return;
                    }

                    // Check if data is loaded
                    // We look for the specific Turkish label "Katılma tarihi" or English "Joined"
                    const bodyText = win.document.body.innerText;
                    if (bodyText.includes('Katılma tarihi') || bodyText.includes('Joined')) {

                        // Data is loaded, extract it
                        const data = this.extractFromWindow(win);

                        // Close and finish
                        win.close();
                        clearInterval(interval);
                        resolve(data);
                    }
                } catch (e) {
                    // Cross-origin errors shouldn't happen on same domain, but just in case
                }

                if (attempts >= maxAttempts) {
                    console.warn(`Timeout waiting for ${username}`);
                    win.close();
                    clearInterval(interval);
                    resolve({ error: 'timeout' });
                }
            }, 1000); // Check every 1 second
        });
    }

    extractFromWindow(win) {
        try {
            const doc = win.document;

            // Helper to find text following a specific label
            const getValueByLabel = (labelText) => {
                // Find all elements containing the label
                // We use a broad search because structure varies
                const elements = doc.querySelectorAll('span, div');

                for (let el of elements) {
                    // Check exact text or close to it to avoid false positives
                    if (el.innerText && el.innerText.trim() === labelText) {

                        // Navigate up to the container (usually div[dir="ltr"])
                        const parent = el.closest('div[dir="ltr"]');

                        // The value is usually in the NEXT sibling container
                        if (parent && parent.nextElementSibling) {
                            return parent.nextElementSibling.innerText;
                        }

                        // Fallback: Sometimes it's just the next sibling element
                        if (el.nextElementSibling) {
                            return el.nextElementSibling.innerText;
                        }
                    }
                }
                return 'N/A';
            };

            // 1. Join Date
            let joinDate = getValueByLabel('Katılma tarihi');
            if (joinDate === 'N/A') joinDate = getValueByLabel('Joined');

            // 2. Location
            let location = getValueByLabel('Hesabın bulunduğu ülke/bölge');
            if (location === 'N/A') location = getValueByLabel('Location');

            // 3. Verified Since
            let verifiedSince = getValueByLabel('Verified since');
            if (verifiedSince === 'N/A') verifiedSince = getValueByLabel('tarihinden bu yana');

            // 4. Connection Method
            let connection = getValueByLabel('Şunun aracılığıyla bağlandı:');
            if (connection === 'N/A') connection = getValueByLabel('Şunun aracılığıyla bağlandı');

            // 5. Username Changes
            let usernameChanges = '0';
            const allText = doc.body.innerText;
            // Look for "2 kullanıcı adı değişikliği"
            const changesMatch = allText.match(/(\d+)\s+kullanıcı adı değişikliği/) || allText.match(/(\d+)\s+username changes/);
            if (changesMatch) usernameChanges = changesMatch[1];

            // 6. Is Verified
            const isVerified = allText.includes('Verified account') || allText.includes('Onaylanmış hesap') ? 'Yes' : 'No';

            // 7. Following/Followers Counts
            // They are usually links with href ending in /following and /verified_followers or /followers
            // Structure: <a href="/user/following"><span>500</span> <span>Following</span></a>
            let followingCount = '0';
            let followersCount = '0';

            const links = doc.querySelectorAll('a[href*="/following"], a[href*="/followers"]');
            links.forEach(link => {
                const text = link.innerText;
                if (text.includes('Takip edilen') || text.includes('Following')) {
                    followingCount = text.split(' ')[0]; // "500 Following" -> "500"
                } else if (text.includes('Takipçi') || text.includes('Followers')) {
                    followersCount = text.split(' ')[0];
                }
            });

            return {
                joinDate,
                location,
                verifiedSince,
                connection,
                usernameChanges,
                isVerified,
                followingCount,
                followersCount
            };

        } catch (e) {
            console.error("Error extracting from window:", e);
            return {};
        }
    }

    // Legacy method kept for reference but unused
    extractFromHtml(html) { return {}; }
}

class FollowerCollector {
    constructor() {
        this.followers = new Map(); // Use Map to avoid duplicates
        this.scrolling = false;
    }

    async sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    extractUserData(userCell) {
        try {
            // Fallback: Get all text and find the handle
            const text = userCell.innerText;
            const lines = text.split('\n');

            // Find the handle (starts with @)
            const handleIndex = lines.findIndex(line => line.startsWith('@'));

            if (handleIndex === -1) return null; // Not a user cell or invalid

            const handle = lines[handleIndex];
            const displayName = lines[handleIndex - 1] || handle; // Fallback to handle if name missing

            return {
                displayName,
                handle,
                profileUrl: `https://x.com/${handle.replace('@', '')}`,
                scrapedAt: new Date().toISOString()
            };
        } catch (e) {
            console.error("Error extracting user data:", e);
            return null;
        }
    }

    async scrollAndCollect(targetCount) {
        console.log(`Starting collection of ${targetCount} followers...`);
        let retries = 0;
        let previousHeight = 0;

        while (this.followers.size < targetCount && retries < CONFIG.MAX_RETRIES) {
            // 1. Scrape current view
            const cells = document.querySelectorAll(CONFIG.SELECTORS.USER_CELL);
            let newFound = 0;

            cells.forEach(cell => {
                const userData = this.extractUserData(cell);
                if (userData && !this.followers.has(userData.handle)) {
                    this.followers.set(userData.handle, userData);
                    newFound++;
                }
            });

            console.log(`Collected: ${this.followers.size} / ${targetCount} (Found ${newFound} new in this batch)`);

            // 2. Scroll down
            window.scrollTo(0, document.body.scrollHeight);
            await this.sleep(CONFIG.SCROLL_DELAY);

            // 3. Check progress
            const currentHeight = document.body.scrollHeight;
            if (currentHeight === previousHeight && newFound === 0) {
                retries++;
                console.log(`No new content... Retry ${retries}/${CONFIG.MAX_RETRIES}`);
            } else {
                retries = 0;
                previousHeight = currentHeight;
            }
        }

        console.log("Collection finished!");
        return Array.from(this.followers.values());
    }
}

class DashboardRenderer {
    constructor() {
        this.container = null;
        this.data = [];
    }

    calculateStats(data) {
        const stats = {
            locations: {},
            changes: {},
            connections: {}
        };

        data.forEach(user => {
            // Location
            const loc = user.location || 'Bilinmiyor';
            stats.locations[loc] = (stats.locations[loc] || 0) + 1;

            // Username Changes
            const change = user.usernameChanges || '0';
            stats.changes[change] = (stats.changes[change] || 0) + 1;

            // Connection
            const conn = user.connection || 'Bilinmiyor';
            stats.connections[conn] = (stats.connections[conn] || 0) + 1;
        });

        return stats;
    }

    createOverlay() {
        if (this.container) return;

        this.container = document.createElement('div');
        this.container.id = 'twitter-analyzer-dashboard';
        this.container.style.cssText = `
            position: fixed;
            top: 20px;
            right: 20px;
            width: 350px;
            max-height: 80vh;
            overflow-y: auto;
            background: #000;
            border: 1px solid #333;
            border-radius: 12px;
            padding: 16px;
            z-index: 9999;
            color: #fff;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            box-shadow: 0 4px 12px rgba(0,0,0,0.5);
        `;
        document.body.appendChild(this.container);
    }

    renderInitial() {
        this.createOverlay();
        this.container.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 10px;">
                <h2 style="font-size: 18px; font-weight: bold; margin: 0 0 10px 0;">Twitter Analizcisi</h2>
                <p style="font-size: 12px; color: #aaa;">Lütfen bir işlem seçin:</p>
                
                <button id="btn-scan-all" style="padding: 10px; background: #1d9bf0; color: white; border: none; border-radius: 20px; font-weight: bold; cursor: pointer;">
                    🚀 Tüm Takipçileri Tara
                </button>
                
                <button id="btn-scan-50" style="padding: 10px; background: #333; color: white; border: 1px solid #555; border-radius: 20px; font-weight: bold; cursor: pointer;">
                    🧪 Test (İlk 50 Kişi)
                </button>

                <div style="margin-top: 10px; font-size: 11px; color: #666;">
                    * "Tümünü Tara" seçeneği listenin sonuna kadar gider.
                </div>
            </div>
        `;

        document.getElementById('btn-scan-all').onclick = () => startTwitterAnalysis(Infinity, true);
        document.getElementById('btn-scan-50').onclick = () => startTwitterAnalysis(50, true);
    }

    renderProgress(current, total, status = 'Analiz ediliyor...') {
        this.createOverlay();
        // Calculate percentage
        const percent = total > 0 && total !== Infinity ? Math.round((current / total) * 100) : 0;

        this.container.innerHTML = `
            <div style="text-align: center;">
                <h3 style="font-size: 16px; margin-bottom: 10px;">${status}</h3>
                <div style="font-size: 24px; font-weight: bold; margin-bottom: 5px;">${current} / ${total === Infinity ? '?' : total}</div>
                <div style="font-size: 12px; color: #aaa; margin-bottom: 15px;">Kişi Tarandı</div>
                
                <div style="background: #333; height: 10px; border-radius: 5px; overflow: hidden; margin-bottom: 15px;">
                    <div style="background: #00ba7c; height: 100%; width: ${percent}%"></div>
                </div>

                <button id="btn-stop" style="padding: 8px 20px; background: #f4212e; color: white; border: none; border-radius: 20px; font-weight: bold; cursor: pointer;">
                    🛑 Durdur
                </button>
            </div>
        `;

        document.getElementById('btn-stop').onclick = () => {
            window.analyzerAborted = true;
            this.container.innerHTML += `<div style="color: #f4212e; margin-top: 10px;">Durduruluyor...</div>`;
        };
    }

    render(data) {
        this.data = data;
        this.createOverlay();
        const stats = this.calculateStats(data);
        const total = data.length;

        const generateBar = (label, count) => {
            const percent = ((count / total) * 100).toFixed(1);
            return `
                <div style="margin-bottom: 8px;">
                    <div style="display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 2px;">
                        <span>${label}</span>
                        <span>${count} (%${percent})</span>
                    </div>
                    <div style="background: #333; height: 6px; border-radius: 3px; overflow: hidden;">
                        <div style="background: #1d9bf0; height: 100%; width: ${percent}%"></div>
                    </div>
                </div>
            `;
        };

        const renderSection = (title, statObj) => {
            const sorted = Object.entries(statObj).sort((a, b) => b[1] - a[1]).slice(0, 5); // Top 5
            return `
                <div style="margin-bottom: 20px;">
                    <h3 style="font-size: 14px; font-weight: bold; margin-bottom: 10px; border-bottom: 1px solid #333; padding-bottom: 5px;">${title}</h3>
                    ${sorted.map(([k, v]) => generateBar(k, v)).join('')}
                </div>
            `;
        };

        this.container.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 15px;">
                <h2 style="font-size: 18px; font-weight: bold; margin: 0;">Analiz (${total})</h2>
                <button onclick="document.getElementById('twitter-analyzer-dashboard').remove()" style="background: none; border: none; color: #666; cursor: pointer; font-size: 16px;">✕</button>
            </div>
            
            <!-- STATS -->
            <div>
                ${renderSection('🌍 Ülke / Bölge', stats.locations)}
                ${renderSection('🔄 Kullanıcı Adı Değişikliği', stats.changes)}
                ${renderSection('📱 Bağlantı Yöntemi', stats.connections)}
                ${renderSection('✅ Onaylı Hesap', { 'Evet': data.filter(u => u.isVerified === 'Yes').length, 'Hayır': data.filter(u => u.isVerified === 'No').length })}
            </div>

            <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid #333; display: flex; gap: 10px;">
                <button id="btn-download-csv" style="flex: 1; padding: 8px; background: #1d9bf0; color: white; border: none; border-radius: 20px; font-weight: bold; cursor: pointer;">CSV İndir</button>
                <button id="btn-restart" style="flex: 1; padding: 8px; background: #333; color: white; border: none; border-radius: 20px; font-weight: bold; cursor: pointer;">Yeni Analiz</button>
            </div>

            <div style="margin-top: 15px; text-align: center; font-size: 11px; color: #666;">
                Teşekkür etmek isterseniz: <a href="https://x.com/tufankoc00" target="_blank" style="color: #1d9bf0; text-decoration: none;">@tufankoc00</a>
            </div>
        `;

        document.getElementById('btn-download-csv').onclick = () => {
            const exporter = new DataExporter();
            exporter.downloadCSV(this.data);
        };

        document.getElementById('btn-restart').onclick = () => {
            this.renderInitial();
        };
    }
}

class DataExporter {
    convertToCSV(data) {
        if (!data || data.length === 0) return '';

        // Get all unique keys from all objects
        const allKeys = new Set();
        data.forEach(row => Object.keys(row).forEach(k => allKeys.add(k)));
        const headers = Array.from(allKeys);

        const rows = data.map(row =>
            headers.map(header => {
                const val = row[header] || '';
                return `"${String(val).replace(/"/g, '""')}"`;
            }).join(',')
        );

        return `${headers.join(',')}\n${rows.join('\n')}`;
    }

    downloadCSV(data, filename = 'twitter_followers.csv') {
        const csv = this.convertToCSV(data);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');

        if (navigator.msSaveBlob) { // IE 10+
            navigator.msSaveBlob(blob, filename);
        } else {
            const url = URL.createObjectURL(blob);
            link.setAttribute('href', url);
            link.setAttribute('download', filename);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        }
    }
}

// Global Abort Flag
window.analyzerAborted = false;

// Main Function exposed to user
async function startTwitterAnalysis(count = 50, deepAnalyze = true) {
    window.analyzerAborted = false;
    const collector = new FollowerCollector();
    const analyzer = new ProfileAnalyzer();
    const dashboard = new DashboardRenderer();

    // 1. Collect Users
    // If count is Infinity, we scroll until the end
    dashboard.renderProgress(0, count, 'Kullanıcılar Toplanıyor...');

    // We need to hook into collector to update UI during scrolling?
    // For simplicity, we just show "Collecting..." and the count at the end of batches

    // Monkey-patch collector log to update UI
    const originalLog = console.log;
    const updateCollectionUI = (collected) => {
        dashboard.renderProgress(collected, count, 'Kullanıcılar Listeden Toplanıyor...');
    };

    // We'll modify collector slightly to support this or just rely on the loop below
    // Actually, let's just run it. The collector logs to console, but we want UI updates.
    // Let's pass a callback to scrollAndCollect if we were refactoring, but for now let's just wait.

    const users = await collector.scrollAndCollect(count);

    if (window.analyzerAborted) {
        console.warn("Aborted by user.");
        dashboard.renderInitial();
        return;
    }

    if (users.length === 0) {
        console.warn("No followers collected.");
        alert("Hiç kullanıcı bulunamadı. Lütfen Takipçiler sayfasında olduğunuzdan emin olun.");
        dashboard.renderInitial();
        return;
    }

    // 2. Deep Analysis (Optional)
    if (deepAnalyze) {
        console.log(`Starting Deep Analysis for ${users.length} users...`);
        let consecutiveErrors = 0;

        for (let i = 0; i < users.length; i++) {
            if (window.analyzerAborted) break;

            const user = users[i];
            if (user.handle) {
                const username = user.handle.replace('@', '');

                // Update progress in UI
                dashboard.renderProgress(i + 1, users.length, `Analiz Ediliyor: ${username}`);

                // Smart Delay: 2-5 seconds normally
                await collector.sleep(2000 + Math.random() * 3000);

                // fetchProfile now returns the data object directly (via popup)
                const deepData = await analyzer.fetchProfile(username);

                // Check for errors/timeouts
                if (deepData.error === 'timeout') {
                    consecutiveErrors++;
                    console.warn(`Timeout detected (${consecutiveErrors}). Cooling down...`);

                    // If we hit a timeout, it's likely a rate limit or slow connection.
                    // Wait 30 seconds to be safe.
                    for (let s = 30; s > 0; s--) {
                        if (window.analyzerAborted) break;
                        dashboard.renderProgress(i + 1, users.length, `⚠️ Hız Limiti! Bekleniyor: ${s}s`);
                        await collector.sleep(1000);
                    }

                    // If multiple errors in a row, increase wait
                    if (consecutiveErrors > 2) {
                        for (let s = 60; s > 0; s--) {
                            if (window.analyzerAborted) break;
                            dashboard.renderProgress(i + 1, users.length, `⚠️ Çok Fazla İstek! Uzun Bekleme: ${s}s`);
                            await collector.sleep(1000);
                        }
                    }
                } else {
                    consecutiveErrors = 0; // Reset on success
                }

                // Merge data (excluding error field)
                if (!deepData.error) {
                    users[i] = { ...user, ...deepData };
                }
            }
        }
    }

    // 3. Render Final Dashboard
    dashboard.render(users);
    console.log(`Successfully analyzed ${users.length} followers.`);
}

// Auto-Init
(function init() {
    const dashboard = new DashboardRenderer();
    dashboard.renderInitial();
    console.log("Twitter Analyzer Ready!");
})();
