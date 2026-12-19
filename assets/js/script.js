// Safe storage wrapper to prevent crashes in sandboxed iframes (e.g. AI Studio preview)
        let firebaseAuth = null;
        let pendingPasswordUpgrade = false;

        const safeStorage = {
            getItem(key) {
                try {
                    return localStorage.getItem(key);
                } catch(e) {
                    console.warn('Storage read blocked by sandbox rules:', e);
                    return null;
                }
            },
            setItem(key, value) {
                try {
                    localStorage.setItem(key, value);
                } catch(e) {
                    console.warn('Storage write blocked by sandbox rules:', e);
                }
            },
            removeItem(key) {
                try {
                    localStorage.removeItem(key);
                } catch(e) {
                    console.warn('Storage removal blocked by sandbox rules:', e);
                }
            }
        };
        safeStorage.removeItem('kisskr_anon_user');

        // Blogger Feed Loader with robust JSONP to bypass CORS completely
        function fetchBloggerJSONP(url) {
            return new Promise((resolve, reject) => {
                const callbackName = 'blogger_cb_' + Math.random().toString(36).substring(2, 15);
                window[callbackName] = function(data) {
                    resolve(data);
                    try {
                        delete window[callbackName];
                    } catch(e) {
                        window[callbackName] = undefined;
                    }
                    script.remove();
                };
                const script = document.createElement('script');
                const sep = url.includes('?') ? '&' : '?';
                script.src = url + sep + 'alt=json-in-script&callback=' + callbackName;
                script.onerror = (err) => {
                    reject(err);
                    try {
                        delete window[callbackName];
                    } catch(e) {
                        window[callbackName] = undefined;
                    }
                    script.remove();
                };
                document.body.appendChild(script);
            });
        }

        function getHighQualityPosterUrl(url) {
            if (!url) return 'https://via.placeholder.com/300x450/1a1a1a/888?text=Poster';
            if (url.includes('googleusercontent.com') || url.includes('blogspot.com')) {
                // Replace path sizes like /s72-c/ or /w120-h180/ with /w400-h600-c/
                let cleanUrl = url.replace(/\/s\d+(-[c|g|r])?\//, '/w400-h600-c/');
                cleanUrl = cleanUrl.replace(/\/w\d+-h\d+(-[c|g|r])?\//, '/w400-h600-c/');
                // Replace query param sizes like =s72-c or =w120-h180
                cleanUrl = cleanUrl.replace(/=s\d+(-[c|g|r])?/, '=w400-h600-c');
                cleanUrl = cleanUrl.replace(/=w\d+-h\d+(-[c|g|r])?/, '=w400-h600-c');
                return cleanUrl;
            }
            return url;
        }

        function getHighQualityBackdropUrl(url) {
            if (!url) return '';
            if (url.includes('googleusercontent.com') || url.includes('blogspot.com')) {
                // Replace path sizes like /s72-c/ or /w120-h180/ with /w1200-h675-c/
                let cleanUrl = url.replace(/\/s\d+(-[c|g|r])?\//, '/w1200-h675-c/');
                cleanUrl = cleanUrl.replace(/\/w\d+-h\d+(-[c|g|r])?\//, '/w1200-h675-c/');
                cleanUrl = cleanUrl.replace(/=s\d+(-[c|g|r])?/, '=w1200-h675-c');
                cleanUrl = cleanUrl.replace(/=w\d+-h\d+(-[c|g|r])?/, '=w1200-h675-c');
                return cleanUrl;
            }
            return url;
        }

        // Favorites persistence
        function hasAuthenticatedUser() {
            return Boolean(firebaseAuth && firebaseAuth.currentUser && !pendingPasswordUpgrade);
        }

        function requireAuthenticatedUser(message) {
            if (hasAuthenticatedUser()) return true;
            showAppToast(message);
            if (typeof window.openAuthModal === 'function') {
                window.openAuthModal('signin');
            }
            return false;
        }

        function getFavorites() {
            if (!hasAuthenticatedUser()) return [];
            try {
                return JSON.parse(safeStorage.getItem('favoritos') || '[]');
            } catch(e) {
                return [];
            }
        }

        window.toggleFavorite = function() {
            if (!currentContent) return;
            if (!requireAuthenticatedUser('Inicia sesión para guardar favoritos.')) return;
            const favs = getFavorites();
            const idx = favs.indexOf(currentContent.id);
            if (idx === -1) {
                favs.push(currentContent.id);
                safeStorage.setItem('favoritos', JSON.stringify(favs));
                showAppToast('Añadido a favoritos');
            } else {
                favs.splice(idx, 1);
                safeStorage.setItem('favoritos', JSON.stringify(favs));
                showAppToast('Eliminado de favoritos');
            }
            updateFavoriteButton();
            if (typeof syncFavoritesToFirebase === 'function') {
                syncFavoritesToFirebase(favs);
            }
        };

        function updateFavoriteButton() {
            const btn = document.querySelector('.details-icon-btn[onclick="toggleFavorite()"]');
            if (btn && currentContent) {
                const favs = getFavorites();
                const isFav = favs.includes(currentContent.id);
                btn.innerHTML = `<i class="material-icons-round">${isFav ? 'check' : 'add'}</i>`;
            }
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                loadContent();
            });
        } else {
            loadContent();
        }

        const sidebar = document.getElementById('sidebar');
        const overlay = document.getElementById('overlay');
        const menuBtn = document.getElementById('menuBtn');
        const contentGrid = document.getElementById('contentGrid');
        const genresBar = document.getElementById('genresBar');
        const detailsContainer = document.getElementById('detailsContainer');
        const settingsContainer = document.getElementById('settingsContainer');
        const searchContainer = document.getElementById('searchContainer');
        const searchBtn = document.getElementById('searchBtn');
        const sidebarUserAvatar = document.getElementById('sidebarUserAvatar');
        const favoritesProfile = document.getElementById('favoritesProfile');
        const moreBtn = document.getElementById('moreBtn');
        const topAppBar = document.getElementById('topAppBar');
        const mainContent = document.getElementById('mainContent');

        let currentType = 'movie';
        let currentGenre = '';
        let currentContent = null;
        let allItems = [];
        let isLoaded = false;
        let displayedLimit = 30;

        function toggleSidebar(open) {
            sidebar.classList.toggle('open', open);
            overlay.classList.toggle('active', open);
        }

        menuBtn.addEventListener('click', () => {
            if (detailsContainer.classList.contains('active') || settingsContainer.classList.contains('active')) {
                showList();
            } else {
                toggleSidebar(true);
            }
        });

        function showList() {
            topAppBar.style.display = 'flex';
            mainContent.style.marginTop = '56px';
            detailsContainer.classList.remove('active');
            settingsContainer.classList.remove('active');
            searchContainer.classList.remove('active');
            contentGrid.style.display = 'grid';

            if (currentType === 'favoritos') {
                genresBar.style.display = 'none';
                favoritesProfile.style.display = 'block';
            } else {
                genresBar.style.display = 'flex';
                favoritesProfile.style.display = 'none';
            }

            searchBtn.style.display = 'flex';
            sidebarUserAvatar.style.display = 'flex';
            moreBtn.style.display = 'flex';
            menuBtn.innerHTML = '<i class="material-icons-round">menu</i>';
            displayedLimit = 30;
            renderGrid();
        }
        window.showList = showList;

        function showDetails() {
            topAppBar.style.display = 'none';
            mainContent.style.marginTop = '0';
            contentGrid.style.display = 'none';
            genresBar.style.display = 'none';
            settingsContainer.classList.remove('active');
            searchContainer.classList.remove('active');
            favoritesProfile.style.display = 'none';
            detailsContainer.classList.add('active');
            searchBtn.style.display = 'flex';
            moreBtn.style.display = 'flex';
            menuBtn.innerHTML = '<i class="material-icons-round">arrow_back</i>';
        }

        function showSettings() {
            topAppBar.style.display = 'flex';
            mainContent.style.marginTop = '56px';
            contentGrid.style.display = 'none';
            genresBar.style.display = 'none';
            detailsContainer.classList.remove('active');
            searchContainer.classList.remove('active');
            favoritesProfile.style.display = 'none';
            settingsContainer.classList.add('active');
            searchBtn.style.display = 'none';
            sidebarUserAvatar.style.display = 'none';
            moreBtn.style.display = 'none';
            menuBtn.innerHTML = '<i class="material-icons-round">arrow_back</i>';
        }

        function showSearch() {
            topAppBar.style.display = 'none';
            mainContent.style.marginTop = '0';
            contentGrid.style.display = 'none';
            genresBar.style.display = 'none';
            detailsContainer.classList.remove('active');
            settingsContainer.classList.remove('active');
            favoritesProfile.style.display = 'none';
            searchContainer.classList.add('active');
            document.getElementById('searchInput').focus();
        }

        overlay.addEventListener('click', () => toggleSidebar(false));

        function selectContentType(type, selectedItem) {
            currentType = type;
            document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
            if (selectedItem) selectedItem.classList.add('active');
            toggleSidebar(false);
            currentGenre = '';
            document.querySelectorAll('.genre-chip').forEach(chip => chip.classList.remove('active'));
            const allGenresChip = document.querySelector('.genre-chip[data-genre=""]');
            if (allGenresChip) allGenresChip.classList.add('active');
            showList();
        }

        document.querySelectorAll('.nav-item').forEach(item => {
            item.addEventListener('click', () => {
                const type = item.getAttribute('data-type');
                if (type) selectContentType(type, item);
            });
        });

        sidebarUserAvatar.addEventListener('click', () => selectContentType('favoritos'));

        window.toggleSeasonPanel = function(panelId, button) {
            const allPanels = document.querySelectorAll('.episodes-panel');
            const allButtons = document.querySelectorAll('.season-btn');
            const targetPanel = document.getElementById(panelId);

            const isCurrentlyOpen = targetPanel.style.display !== 'none';

            allPanels.forEach(panel => {
                panel.style.display = 'none';
            });
            allButtons.forEach(btn => {
                btn.querySelector('i').textContent = 'expand_more';
            });

            if (!isCurrentlyOpen) {
                targetPanel.style.display = 'grid';
                button.querySelector('i').textContent = 'expand_less';
            }
        };

        // Variables de idioma (1 = Español, 2 = Castellano, 3 = Portugués, 4 = VOSE)
        const LANGUAGES = {
            "1": {
                name: "Español",
                flag: "https://www.worldometers.info/images/flags/w160/mx.webp"
            },
            "2": {
                name: "Castellano",
                flag: "https://www.worldometers.info/images/flags/w160/es.webp"
            },
            "3": {
                name: "Portugués",
                flag: "https://www.worldometers.info/images/flags/w160/br.webp"
            },
            "4": {
                name: "VOSE",
                flag: "https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEholdBhazH_vd6YfpE25sahJlTn1rKp3YnZYSVlrN2ghoqek1YOyMsZTxZlm9tesqAhy1aNmF5Db95GoFPfn86u8AUfPfxh4_MX9LHvFHIvbR8y6_QXRoecVR4QR0tMlr_JIYpuu1-0JWlRF1yYwnJqCjMvB0G8SBKwKypJ_uI6Sro-dWmrNfOt29iKW9ZM/s0-rw/flag-vose.png"
            }
        };

        function getLanguageData(langVal) {
            if (!langVal) return LANGUAGES["1"];
            const key = String(langVal).trim();
            if (LANGUAGES[key]) return LANGUAGES[key];
            const lower = key.toLowerCase();
            if (lower.includes("latino")) return LANGUAGES["1"];
            if (lower.includes("castellano") || lower.includes("españa")) return LANGUAGES["2"];
            if (lower.includes("español")) return LANGUAGES["1"];
            if (lower.includes("portugués") || lower.includes("português") || lower.includes("portugues") || lower.includes("portuguese") || lower.includes("brasil")) return LANGUAGES["3"];
            if (lower.includes("vose") || lower.includes("original") || lower.includes("english") || lower.includes("ingles") || lower.includes("inglés") || lower.includes("sub")) return LANGUAGES["4"];
            return { name: key, flag: "" };
        }

        function getItemFlags(item) {
            const langSet = new Set();
            const flags = [];
            const addLang = (l) => {
                const data = getLanguageData(l);
                if (data.flag && !langSet.has(data.flag)) {
                    langSet.add(data.flag);
                    flags.push(data);
                }
            };
            if (Array.isArray(item.servidores)) {
                item.servidores.forEach(s => { if (s && s.language) addLang(s.language); });
            }
            if (item.seasons && typeof item.seasons === 'object') {
                Object.values(item.seasons).forEach(epList => {
                    if (Array.isArray(epList)) {
                        epList.forEach(ep => {
                            if (ep && Array.isArray(ep.servers)) {
                                ep.servers.forEach(s => { if (s && s.language) addLang(s.language); });
                            }
                        });
                    }
                });
            }
            return flags;
        }

        function renderSkeletons(count = 16) {
            let html = '';
            for (let i = 0; i < count; i++) {
                html += '<div class="poster-loading-card"><span class="poster-loader" aria-hidden="true"></span></div>';
            }
            return html;
        }

        function renderPosterCard(item) {
            const imgStr = item.poster_url || 'https://via.placeholder.com/300x450/1a1a1a/888?text=Poster';
            const flags = getItemFlags(item);
            const flagsHtml = flags.length > 0
                ? `<div class="poster-flags">${flags.map(f => `<img src="${f.flag}" alt="${f.name}" title="${f.name}">`).join('')}</div>`
                : '';
            const ratingHtml = (item.rating && item.rating !== 'N/A')
                ? `<div class="poster-rating"><i class="material-icons-round">star</i><span>${item.rating}</span></div>`
                : '';
            const yearHtml = (item.año && item.año !== 'N/A')
                ? `<div class="poster-year">${item.año}</div>`
                : '';

            return `
                <div class="poster-card" onclick="openDetails('${item._baseType}', '${item.id}')">
                    ${flagsHtml}
                    ${ratingHtml}
                    ${yearHtml}
                    <span class="poster-loader" aria-hidden="true"></span>
                    <img src="${imgStr}" alt="${item.titulo}" loading="lazy" onload="this.parentElement.classList.add('image-loaded')" onerror="if (this.dataset.fallbackApplied) { this.parentElement.classList.add('image-error'); } else { this.dataset.fallbackApplied = 'true'; this.src = 'https://via.placeholder.com/300x450/1a1a1a/888?text=Poster'; }">
                </div>
            `;
        }

        window.showServersMenu = function(servidores) {
            const toast = document.getElementById('loadingToast');
            const overlay = document.getElementById('serversModalOverlay');
            const list = document.getElementById('serversList');

            toast.classList.add('show');

            setTimeout(() => {
                toast.classList.remove('show');
                list.innerHTML = '';

                if (!servidores || servidores.length === 0) {
                    list.innerHTML = '<div style="color: #888; text-align: center; padding: 20px;">No hay servidores disponibles.</div>';
                } else {
                    servidores.forEach(srv => {
                        let domain = 'Servidor';
                        if (srv.url) {
                            try {
                                domain = new URL(srv.url).hostname.replace('www.', '');
                            } catch(e) {}
                        }
                        const srvName = srv.server || domain;
                        const langObj = getLanguageData(srv.language);
                        const flagImg = langObj.flag ? `<img src="${langObj.flag}" alt="${langObj.name}" style="width: 16px; height: 11px; object-fit: cover; border-radius: 2px; vertical-align: middle; margin-right: 4px;">` : '';
                        const type = srv.type || 'N/A';

                        list.innerHTML += `
                            <div class="server-btn" onclick="openPlayer('${srv.url}')">
                                <div class="server-info">
                                    <div class="server-icon"><i class="material-icons-round">play_circle</i></div>
                                    <div>
                                        <div style="font-weight: 500;">${srvName}</div>
                                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px; display: flex; align-items: center;">
                                            ${flagImg}<span>${langObj.name}</span>&nbsp;•&nbsp;<span style="color: var(--primary-color); font-weight: 500;">${type}</span>
                                        </div>
                                    </div>
                                </div>
                                <i class="material-icons-round" style="color: #666; font-size: 18px;">play_arrow</i>
                            </div>
                        `;
                    });
                }
                overlay.classList.add('active');
            }, 800);
        };

        // --- Guardado y continuación de reproducción ---
        let activePlaybackContext = null;
        let playbackInterval = null;
        let shakaPlayerInstance = null;
        let shakaManifestLoaded = false;
        let activeDirectVideo = null;

        function getPlaybackMap() {
            try {
                return JSON.parse(safeStorage.getItem('movise_playback') || '{}');
            } catch (e) {
                return {};
            }
        }

        function getPlaybackKey(type, contentId, seasonNum, episodeIdx) {
            if (type === 'movie') {
                return `movie_${contentId}`;
            }
            return `serie_${contentId}_s${seasonNum}_e${episodeIdx}`;
        }

        function getPlaybackProgress(type, contentId, seasonNum, episodeIdx) {
            if (!hasAuthenticatedUser()) return null;
            const map = getPlaybackMap();
            const key = getPlaybackKey(type, contentId, seasonNum, episodeIdx);
            return map[key] || null;
        }

        function savePlaybackProgress(key, data) {
            if (!hasAuthenticatedUser()) return;
            const map = getPlaybackMap();
            map[key] = data;
            safeStorage.setItem('movise_playback', JSON.stringify(map));
        }

        function formatPlaybackTime(seconds) {
            const sec = Math.max(0, Math.floor(Number(seconds) || 0));
            const h = Math.floor(sec / 3600);
            const m = Math.floor((sec % 3600) / 60);
            const s = sec % 60;
            if (h > 0) {
                return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
            }
            return `${m}:${String(s).padStart(2, '0')}`;
        }

        function parseDurationToSeconds(str) {
            if (!str || str === 'N/A') return 0;
            if (typeof str === 'number') return str;
            const s = String(str).trim().toLowerCase();
            if (/^\d+:\d{1,2}(:\d{1,2})?$/.test(s)) {
                const parts = s.split(':').map(Number);
                if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
                if (parts.length === 2) return parts[0] * 60 + parts[1];
            }
            let total = 0;
            const hMatch = s.match(/(\d+)\s*h/);
            const mMatch = s.match(/(\d+)\s*m/);
            const sMatch = s.match(/(\d+)\s*s/);
            if (hMatch || mMatch || sMatch) {
                if (hMatch) total += parseInt(hMatch[1], 10) * 3600;
                if (mMatch) total += parseInt(mMatch[1], 10) * 60;
                if (sMatch) total += parseInt(sMatch[1], 10);
                return total;
            }
            const num = parseFloat(s);
            if (!isNaN(num) && num > 0) {
                return num * 60;
            }
            return 0;
        }

        function probeVideoDuration(url) {
            return new Promise((resolve) => {
                if (!url) return resolve(0);
                const tempVideo = document.createElement('video');
                tempVideo.preload = 'metadata';
                let resolved = false;
                const finish = (dur) => {
                    if (resolved) return;
                    resolved = true;
                    tempVideo.removeAttribute('src');
                    tempVideo.load();
                    resolve(dur && isFinite(dur) && dur > 0 ? dur : 0);
                };
                const timer = setTimeout(() => finish(0), 8000);
                tempVideo.onloadedmetadata = () => {
                    clearTimeout(timer);
                    finish(tempVideo.duration);
                };
                tempVideo.onerror = () => {
                    clearTimeout(timer);
                    finish(0);
                };
                tempVideo.src = url;
            });
        }

        function applyResumeToUrl(url, resumeSeconds) {
            const sec = Math.floor(Number(resumeSeconds) || 0);
            if (!url || sec <= 0) return url;
            if (url.includes('#t=')) return url;
            if (url.includes('#')) return url;
            return `${url}#t=${sec}`;
        }

        function getDirectMediaType(url) {
            try {
                const pathname = new URL(url, window.location.href).pathname.toLowerCase();
                if (pathname.endsWith('.m3u8')) return 'hls';
                if (pathname.endsWith('.mp4')) return 'mp4';
            } catch (error) {
                console.warn('URL de reproducción no válida:', error);
            }
            return null;
        }

        function sendSeekToIframe(iframe, seconds) {
            const sec = Math.floor(Number(seconds) || 0);
            if (!iframe || !iframe.contentWindow || sec <= 0) return;
            try {
                iframe.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [sec, true] }), '*');
                iframe.contentWindow.postMessage(JSON.stringify({ method: 'setCurrentTime', value: sec }), '*');
                iframe.contentWindow.postMessage({ api: 'seek', set: sec }, '*');
                iframe.contentWindow.postMessage({ type: 'seek', time: sec, currentTime: sec }, '*');
            } catch (e) {}
        }

        window.addEventListener('message', (e) => {
            if (!activePlaybackContext) return;
            let data = e.data;
            if (typeof data === 'string') {
                try { data = JSON.parse(data); } catch (err) { return; }
            }
            if (!data || typeof data !== 'object') return;

            const dur = Number(data.duration || (data.info && data.info.duration) || (data.data && data.data.duration) || 0);
            if (dur > 0 && isFinite(dur)) {
                activePlaybackContext.duration = dur;
            }

            const cur = Number(
                data.currentTime !== undefined ? data.currentTime :
                data.time !== undefined ? data.time :
                data.seconds !== undefined ? data.seconds :
                (data.info && data.info.currentTime !== undefined) ? data.info.currentTime :
                (data.data && data.data.currentTime !== undefined) ? data.data.currentTime : NaN
            );
            if (!isNaN(cur) && cur >= 0 && isFinite(cur)) {
                activePlaybackContext.currentTime = cur;
                activePlaybackContext.lastExternalUpdate = Date.now();
            }

            const evt = String(data.event || data.type || '').toLowerCase();
            if (evt === 'ended' || evt === 'complete' || evt === 'finish') {
                activePlaybackContext.completed = true;
                activePlaybackContext.currentTime = 0;
            }
        });

        function persistActivePlayback() {
            if (!activePlaybackContext || !hasAuthenticatedUser()) return;
            const ctx = activePlaybackContext;
            if (ctx.duration > 0 && ctx.currentTime >= ctx.duration - 2) {
                ctx.completed = true;
                ctx.currentTime = 0;
            }
            savePlaybackProgress(ctx.key, {
                currentTime: ctx.completed ? 0 : Math.floor(ctx.currentTime),
                duration: Math.floor(ctx.duration || 0),
                completed: Boolean(ctx.completed)
            });
        }

        function updatePlaybackUI() {
            if (!currentContent) return;
            if (currentContent._baseType === 'movie') {
                const btn = document.getElementById('movieMainPlayBtn');
                if (btn) {
                    const prog = getPlaybackProgress('movie', currentContent.id);
                    if (prog && !prog.completed && prog.currentTime > 0) {
                        btn.innerHTML = `<i class="material-icons-round">play_arrow</i> Continuar ${formatPlaybackTime(prog.currentTime)}`;
                    } else {
                        btn.innerHTML = `<i class="material-icons-round">play_arrow</i> Ver película`;
                    }
                }
            } else if (currentContent.seasons) {
                Object.keys(currentContent.seasons).forEach(seasonNum => {
                    const epList = currentContent.seasons[seasonNum] || [];
                    epList.forEach((ep, idx) => {
                        const progEl = document.getElementById(`ep-progress-${seasonNum}-${idx}`);
                        const durEl = document.getElementById(`ep-duration-${seasonNum}-${idx}`);
                        const prog = getPlaybackProgress('serie', currentContent.id, seasonNum, idx);
                        if (progEl) {
                            if (prog && prog.completed) {
                                progEl.textContent = 'EN 100%';
                            } else if (prog && prog.currentTime > 0) {
                                progEl.textContent = formatPlaybackTime(prog.currentTime);
                            } else {
                                progEl.textContent = '';
                            }
                        }
                        if (durEl && !durEl.textContent.trim() && prog && prog.duration > 0) {
                            durEl.textContent = formatPlaybackTime(prog.duration);
                        }
                    });
                });
            }
        }

        function getShakaUiPlayer(video) {
            const ui = video.ui;
            if (!ui || typeof ui.getControls !== 'function') return null;

            const controls = ui.getControls();
            const player = controls && controls.getPlayer();
            if (player && player !== shakaPlayerInstance) {
                shakaPlayerInstance = player;
                player.addEventListener('error', event => {
                    console.error('Error de Shaka Player:', event.detail);
                    showAppToast('Error al reproducir el video.');
                });
            }
            return player || null;
        }

        function loadNativeDirectVideo(video, url, resumeSeconds, useShakaUi = false) {
            video.controls = !useShakaUi;
            video.onerror = function() {
                console.error('Error al reproducir el archivo de video:', video.error);
                showAppToast('No se pudo reproducir este archivo de video.');
            };
            if (resumeSeconds > 0) {
                const seekToResume = function() {
                    video.removeEventListener('loadedmetadata', seekToResume);
                    if (video.duration > resumeSeconds) {
                        video.currentTime = resumeSeconds;
                        if (activePlaybackContext) activePlaybackContext.hasSeeked = true;
                    }
                };
                video.addEventListener('loadedmetadata', seekToResume);
            }
            video.src = url;
            video.load();
        }

        async function resetDirectPlayer() {
            const video = document.getElementById('directPlayerVideo');
            video.pause();
            const player = shakaPlayerInstance;
            if (player && shakaManifestLoaded) {
                try {
                    await player.unload();
                } catch (error) {
                    console.error('Error al cerrar Shaka Player:', error);
                }
            }
            shakaManifestLoaded = false;
            video.onerror = null;
            video.removeAttribute('src');
            video.load();
            activeDirectVideo = null;
        }

        window.openPlayer = async function(url, isTrailer = false) {
            const playerView = document.getElementById('playerView');
            const playerIframe = document.getElementById('playerIframe');
            const directVideo = document.getElementById('directPlayerVideo');
            const shakaPlayerContainer = document.getElementById('shakaPlayerContainer');
            const mediaType = isTrailer ? null : getDirectMediaType(url);

            if (playbackInterval) {
                clearInterval(playbackInterval);
                playbackInterval = null;
            }

            const pendingTeardown = resetDirectPlayer();
            playerIframe.onload = null;
            playerIframe.src = '';
            playerIframe.style.display = 'none';
            shakaPlayerContainer.style.display = 'none';
            toggleSidebar(false);
            document.body.classList.add('player-view-active');

            if (isTrailer) {
                activePlaybackContext = null;
                playerIframe.style.display = 'block';
                playerIframe.src = url;
                playerView.classList.add('active');
                closeServersModal();
                return;
            }

            let resumeSeconds = 0;
            if (activePlaybackContext) {
                const existing = getPlaybackProgress(
                    activePlaybackContext.type,
                    activePlaybackContext.contentId,
                    activePlaybackContext.seasonNum,
                    activePlaybackContext.episodeIdx
                );
                if (existing && !existing.completed && existing.currentTime > 0) {
                    resumeSeconds = existing.currentTime;
                }
                if (existing && existing.duration > 0 && !activePlaybackContext.duration) {
                    activePlaybackContext.duration = existing.duration;
                }
                activePlaybackContext.currentTime = resumeSeconds;
                activePlaybackContext.completed = false;
                activePlaybackContext.hasSeeked = false;
                activePlaybackContext.lastExternalUpdate = 0;

                if (!mediaType) {
                    probeVideoDuration(url).then(dur => {
                        if (dur > 0 && activePlaybackContext) {
                            activePlaybackContext.duration = dur;
                            persistActivePlayback();
                            updatePlaybackUI();
                        }
                    });
                }
            }

            playerView.classList.add('active');
            closeServersModal();

            if (mediaType) {
                await pendingTeardown;
                activeDirectVideo = directVideo;
                shakaPlayerContainer.style.display = 'block';
                const shakaPlayer = getShakaUiPlayer(directVideo);
                const shakaSupported = Boolean(
                    shakaPlayer &&
                    window.shaka &&
                    window.shaka.Player &&
                    window.shaka.Player.isBrowserSupported()
                );

                if (mediaType === 'hls' && shakaSupported) {
                    try {
                        directVideo.controls = false;
                        shakaManifestLoaded = true;
                        await shakaPlayer.load(url, resumeSeconds);
                        if (activePlaybackContext && resumeSeconds > 0) {
                            activePlaybackContext.hasSeeked = true;
                        }
                    } catch (error) {
                        console.error('No se pudo cargar el stream con Shaka Player:', error);
                        showAppToast('No se pudo cargar el stream HLS.');
                    }
                } else {
                    loadNativeDirectVideo(
                        directVideo,
                        url,
                        resumeSeconds,
                        mediaType === 'mp4' && shakaSupported
                    );
                }

                const playPromise = directVideo.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(error => console.info('La reproducción requiere interacción del usuario:', error));
                }
            } else {
                playerIframe.style.display = 'block';
                const finalUrl = applyResumeToUrl(url, resumeSeconds);
                playerIframe.onload = function() {
                    if (activePlaybackContext && resumeSeconds > 0) {
                        sendSeekToIframe(playerIframe, resumeSeconds);
                    }
                };
                playerIframe.src = finalUrl;
            }

            if (activePlaybackContext) {
                playbackInterval = setInterval(() => {
                    if (!activePlaybackContext) return;

                    let directVideoRead = false;
                    let video = activeDirectVideo;
                    if (!video) {
                        try {
                            const iframeDoc = playerIframe.contentDocument || (playerIframe.contentWindow && playerIframe.contentWindow.document);
                            if (iframeDoc) video = iframeDoc.querySelector('video');
                        } catch (e) {
                            // Cross-origin iframe
                        }
                    }
                    if (video) {
                        directVideoRead = true;
                        if (!activePlaybackContext.hasSeeked && resumeSeconds > 0 && video.readyState >= 1) {
                            video.currentTime = resumeSeconds;
                            activePlaybackContext.hasSeeked = true;
                        }
                        if (video.duration && isFinite(video.duration) && video.duration > 0) {
                            activePlaybackContext.duration = video.duration;
                        }
                        if (video.currentTime >= 0 && !video.paused) {
                            activePlaybackContext.currentTime = video.currentTime;
                        }
                        if (video.ended) {
                            activePlaybackContext.completed = true;
                            activePlaybackContext.currentTime = 0;
                        }
                    }

                    if (!directVideoRead && !document.hidden && !activePlaybackContext.completed) {
                        const recentlyUpdatedByPostMessage = (Date.now() - (activePlaybackContext.lastExternalUpdate || 0)) < 2500;
                        if (!recentlyUpdatedByPostMessage) {
                            activePlaybackContext.currentTime += 1;
                        }
                    }

                    persistActivePlayback();
                }, 1000);
            }
        };

        window.closePlayer = async function() {
            if (playbackInterval) {
                clearInterval(playbackInterval);
                playbackInterval = null;
            }
            if (activePlaybackContext) {
                persistActivePlayback();
                updatePlaybackUI();
                activePlaybackContext = null;
            }
            const playerView = document.getElementById('playerView');
            const playerIframe = document.getElementById('playerIframe');
            playerIframe.onload = null;
            playerIframe.src = '';
            await resetDirectPlayer();
            document.getElementById('shakaPlayerContainer').style.display = 'none';
            playerIframe.style.display = 'block';
            playerView.classList.remove('active');
            document.body.classList.remove('player-view-active');
        };

        window.closeServersModal = function() {
            document.getElementById('serversModalOverlay').classList.remove('active');
        };

        window.playMovie = function() {
            const availableServers = getServersWithUrl(currentContent && currentContent.servidores);
            if (!currentContent || availableServers.length === 0) {
                showAppToast('No disponible');
                return;
            }
            if (!hasAuthenticatedUser()) {
                showAppToast('Inicia sesión para guardar el progreso.');
            }

            activePlaybackContext = {
                type: 'movie',
                contentId: currentContent.id,
                key: getPlaybackKey('movie', currentContent.id),
                duration: parseDurationToSeconds(currentContent.duration),
                currentTime: 0,
                completed: false
            };
            showServersMenu(availableServers);
        };

        function getServersWithUrl(servers) {
            return Array.isArray(servers)
                ? servers.filter(server => server && typeof server.url === 'string' && server.url.trim())
                : [];
        }

        function getEpisodeServersWithUrl(episode) {
            return getServersWithUrl(episode && episode.servers);
        }

        function isFirstEpisodeInSeries(content, seasonNum, episodeIdx) {
            if (!content || !content.seasons) return false;
            const firstSeasonNum = Object.keys(content.seasons)
                .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))[0];
            return String(seasonNum) === firstSeasonNum && Number(episodeIdx) === 0;
        }

        function isEpisodeLockedForGuest(content, seasonNum, episodeIdx) {
            return window.MOVISE_LOCK_EPISODES_FOR_GUESTS !== false
                && !hasAuthenticatedUser()
                && !isFirstEpisodeInSeries(content, seasonNum, episodeIdx);
        }

        window.playEpisode = function(seasonNum, index) {
            if (currentContent && currentContent.seasons && currentContent.seasons[seasonNum] && currentContent.seasons[seasonNum][index]) {
                const ep = currentContent.seasons[seasonNum][index];
                if (isEpisodeLockedForGuest(currentContent, seasonNum, index)) {
                    requireAuthenticatedUser('Inicia sesión para desbloquear este episodio.');
                    return;
                }
                const availableServers = getEpisodeServersWithUrl(ep);
                if (availableServers.length === 0) {
                    showAppToast('No disponible');
                    return;
                }
                if (!hasAuthenticatedUser()) {
                    showAppToast('Inicia sesión para guardar el progreso.');
                }

                const epDurHint = parseDurationToSeconds(ep.duration || currentContent.duration);
                activePlaybackContext = {
                    type: 'serie',
                    contentId: currentContent.id,
                    seasonNum: String(seasonNum),
                    episodeIdx: index,
                    key: getPlaybackKey('serie', currentContent.id, seasonNum, index),
                    duration: epDurHint,
                    currentTime: 0,
                    completed: false
                };
                showServersMenu(availableServers);
            } else {
                showAppToast('No disponible');
            }
        };

        window.openDetails = async function(type, paramId) {
            showDetails();
            detailsContainer.innerHTML = '<div class="loader"><i class="material-icons-round">refresh</i></div>';

            const content = allItems.find(i => i.id === paramId);

            if (!content) {
                detailsContainer.innerHTML = '<div style="padding: 20px; text-align: center;">El contenido no existe.</div>';
                return;
            }

            currentContent = content;

            let episodesHtml = '';
            let totalSeasons = 1;
            let seasonsKeys = [];
            let firstSeasonNum = '1';

            if (type !== 'movie') {
                if (content.seasons && Object.keys(content.seasons).length > 0) {
                    seasonsKeys = Object.keys(content.seasons).sort((a, b) => parseInt(a) - parseInt(b));
                    totalSeasons = seasonsKeys.length;
                    firstSeasonNum = seasonsKeys[0] || '1';

                    episodesHtml = seasonsKeys.map((seasonNum, sIdx) => {
                        const episodesList = content.seasons[seasonNum] || [];
                        const panelId = `season-panel-${seasonNum}`;
                        const isFirst = sIdx === 0;

                        const episodesListHtml = episodesList.map((ep, idx) => {
                            const thumbSrc = getHighQualityBackdropUrl(ep.backdrop) || content.backdrop_url || content.poster_url || 'https://via.placeholder.com/400x225/222/666?text=Ep+' + ep.episode;
                            const availableServers = getEpisodeServersWithUrl(ep);
                            const isEpisodeAvailable = availableServers.length > 0;
                            const isEpisodeLocked = isEpisodeLockedForGuest(content, seasonNum, idx);
                            const prog = getPlaybackProgress('serie', content.id, seasonNum, idx);
                            let epProgressText = '';
                            if (prog && prog.completed) {
                                epProgressText = 'EN 100%';
                            } else if (prog && prog.currentTime > 0) {
                                epProgressText = formatPlaybackTime(prog.currentTime);
                            }

                            let epDur = ep.duration || (prog && prog.duration > 0 ? formatPlaybackTime(prog.duration) : '') || (content.duration && content.duration !== 'N/A' ? content.duration : '');

                            if (!ep.duration && isEpisodeAvailable) {
                                probeVideoDuration(availableServers[0].url).then(dur => {
                                    if (dur > 0) {
                                        const durEl = document.getElementById(`ep-duration-${seasonNum}-${idx}`);
                                        if (durEl) durEl.textContent = formatPlaybackTime(dur);
                                    }
                                });
                            }

                            const episodeClasses = `episode-item${isEpisodeAvailable ? '' : ' unavailable'}${isEpisodeLocked ? ' locked' : ''}`;
                            const lockOverlay = isEpisodeLocked
                                ? '<span class="episode-lock-overlay" role="img" aria-label="Inicia sesión para desbloquear"><i class="material-icons-round" aria-hidden="true">lock</i></span>'
                                : '';

                            return `
                                <div class="${episodeClasses}" onclick="playEpisode('${seasonNum}', ${idx})">
                                    <div class="episode-thumb">
                                        <img src="${thumbSrc}" alt="Ep ${ep.episode}" onerror="this.style.display='none'">
                                        ${lockOverlay}
                                        <span class="episode-number-text">Ep ${ep.episode}</span>
                                    </div>
                                    <div class="episode-duration-text">
                                        <span class="episode-progress-left" id="ep-progress-${seasonNum}-${idx}">${epProgressText}</span>
                                        <span class="episode-duration-right" id="ep-duration-${seasonNum}-${idx}">${epDur}</span>
                                    </div>
                                </div>
                            `;
                        }).join('');

                        return `
                            <div class="season-btn" onclick="toggleSeasonPanel('${panelId}', this)">
                                Temporada ${seasonNum}
                                <i class="material-icons-round">${isFirst ? 'expand_less' : 'expand_more'}</i>
                            </div>
                            <div class="episodes-panel" id="${panelId}" style="display: ${isFirst ? 'grid' : 'none'};">
                                ${episodesListHtml}
                            </div>
                        `;
                    }).join('');
                } else {
                    episodesHtml = '<div style="color: #666; font-size: 13px; padding: 10px;">No hay episodios disponibles.</div>';
                }
            }

            const backdrop = content.backdrop_url || content.poster_url || 'https://via.placeholder.com/1200x500/1a1a1a/888?text=Backdrop';
            const poster = content.poster_url || 'https://via.placeholder.com/300x450/1a1a1a/888?text=Poster';
            const releaseYear = content.año || 'N/A';
            const duration = content.duration || 'N/A';
            const rating = content.rating || 'N/A';
            const favs = getFavorites();
            const isFav = favs.includes(content.id);
            const genresText = (content.genero && content.genero.length > 0) ? content.genero.join(' • ') : '';
            const trailerBtnHtml = content.trailer
                ? `<button class="btn-trailer" onclick="openPlayer('${content.trailer}', true)"><i class="material-icons-round">smart_display</i> VER TRÁILER</button>`
                : '';

            const movieProg = type === 'movie' ? getPlaybackProgress('movie', content.id) : null;
            const moviePlayBtnText = (movieProg && !movieProg.completed && movieProg.currentTime > 0)
                ? `Continuar ${formatPlaybackTime(movieProg.currentTime)}`
                : 'Ver película';
            const movieHasAvailableServer = getServersWithUrl(content.servidores).length > 0;
            const firstEpisode = content.seasons && content.seasons[firstSeasonNum] && content.seasons[firstSeasonNum][0];
            const firstEpisodeHasAvailableServer = getEpisodeServersWithUrl(firstEpisode).length > 0;

            let seriesPlayBtnText = 'Ver Episodio 1';
            if (type !== 'movie') {
                const ep1Prog = getPlaybackProgress('serie', content.id, firstSeasonNum, 0);
                if (ep1Prog && !ep1Prog.completed && ep1Prog.currentTime > 0) {
                    seriesPlayBtnText = `Continuar Ep 1 (${formatPlaybackTime(ep1Prog.currentTime)})`;
                }
            }

            const flags = getItemFlags(content);
            const languagesHtml = flags.length > 0
                ? flags.map(f => `
                    <span style="display: inline-flex; align-items: center; gap: 6px; background: rgba(255,255,255,0.06); padding: 4px 10px; border-radius: 4px; font-size: 13px;">
                        ${f.flag ? `<img src="${f.flag}" alt="${f.name}" style="width: 18px; height: 12px; object-fit: cover; border-radius: 2px;">` : ''}
                        <span>${f.name}</span>
                    </span>
                `).join('')
                : '<span style="color: var(--text-secondary);">No especificado</span>';

            detailsContainer.innerHTML = `
                <div class="details-top-bar">
                    <button class="details-icon-btn" onclick="showList()"><i class="material-icons-round">arrow_back</i></button>
                    <button class="details-icon-btn" onclick="toggleFavorite()"><i class="material-icons-round">${isFav ? 'check' : 'add'}</i></button>
                </div>
                <div class="details-wallpaper" style="background-image: url('${backdrop}')"></div>

                <div class="details-header">
                    <img class="details-poster" src="${poster}" alt="${content.titulo}">
                    <div class="details-main-info">
                        <div class="details-title">${content.titulo}</div>
                    </div>
                </div>

                <div class="details-info-bar">
                    <div class="info-pill"><i class="material-icons-round">calendar_today</i><span>${releaseYear}</span></div>
                    ${type !== 'movie' ? `<div class="info-pill"><i class="material-icons-round">layers</i><span>${totalSeasons} Temporada${totalSeasons !== 1 ? 's' : ''}</span></div>` : ''}
                    <div class="info-pill"><i class="material-icons-round">schedule</i><span>${duration}</span></div>
                    <div class="info-pill"><i class="material-icons-round">star</i><span>${rating}</span></div>
                </div>

                ${type === 'movie' ? `
                    <div class="movie-play-container">
                        <button class="btn-full-play${movieHasAvailableServer ? '' : ' unavailable'}" id="movieMainPlayBtn" aria-disabled="${movieHasAvailableServer ? 'false' : 'true'}" onclick="playMovie()">
                            <i class="material-icons-round">play_arrow</i> ${moviePlayBtnText}
                        </button>
                        ${trailerBtnHtml}
                    </div>

                    <div class="details-nav-menu">
                        <button class="details-nav-tab active" data-tab="sinopsis" onclick="switchDetailsTab('sinopsis')">
                            Sinopsis
                        </button>
                        <button class="details-nav-tab" data-tab="acerca" onclick="switchDetailsTab('acerca')">
                            Acerca de
                        </button>
                    </div>

                    <div class="details-tab-content" id="details-tab-sinopsis">
                        <p class="details-synopsis">${content.sinopsis || 'Sin descripción disponible.'}</p>
                    </div>

                    <div class="details-tab-content" id="details-tab-acerca" style="display: none;">
                        <div class="details-about-container">
                            <div class="about-row">
                                <span class="about-label">Título</span>
                                <span class="about-value">${content.titulo || 'N/A'}</span>
                            </div>
                            ${content.alternative_titles ? `
                            <div class="about-row">
                                <span class="about-label">Títulos alternativos</span>
                                <span class="about-value">${content.alternative_titles}</span>
                            </div>` : ''}
                            <div class="about-row">
                                <span class="about-label">Géneros</span>
                                <span class="about-value">${genresText || 'N/A'}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Año</span>
                                <span class="about-value">${releaseYear}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Duración</span>
                                <span class="about-value">${duration}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Rating</span>
                                <span class="about-value">${rating !== 'N/A' ? `${rating} ★` : 'N/A'}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Idiomas</span>
                                <div class="about-value" style="display: flex; flex-wrap: wrap; gap: 6px;">${languagesHtml}</div>
                            </div>
                        </div>
                    </div>
                ` : `
                    <div class="movie-play-container">
                        <button class="btn-full-play${firstEpisodeHasAvailableServer ? '' : ' unavailable'}" id="serieMainPlayBtn" aria-disabled="${firstEpisodeHasAvailableServer ? 'false' : 'true'}" onclick="playEpisode('${firstSeasonNum}', 0)">
                            <i class="material-icons-round">play_arrow</i> ${seriesPlayBtnText}
                        </button>
                        ${trailerBtnHtml}
                    </div>

                    <div class="details-nav-menu">
                        <button class="details-nav-tab active" data-tab="episodios" onclick="switchDetailsTab('episodios')">
                            Episodios
                        </button>
                        <button class="details-nav-tab" data-tab="sinopsis" onclick="switchDetailsTab('sinopsis')">
                            Sinopsis
                        </button>
                        <button class="details-nav-tab" data-tab="acerca" onclick="switchDetailsTab('acerca')">
                            Acerca de
                        </button>
                    </div>

                    <div class="details-tab-content" id="details-tab-episodios">
                        <div class="episodes-container">
                            ${episodesHtml}
                        </div>
                    </div>

                    <div class="details-tab-content" id="details-tab-sinopsis" style="display: none;">
                        <p class="details-synopsis">${content.sinopsis || 'Sin descripción disponible.'}</p>
                    </div>

                    <div class="details-tab-content" id="details-tab-acerca" style="display: none;">
                        <div class="details-about-container">
                            <div class="about-row">
                                <span class="about-label">Título</span>
                                <span class="about-value">${content.titulo || 'N/A'}</span>
                            </div>
                            ${content.alternative_titles ? `
                            <div class="about-row">
                                <span class="about-label">Títulos alternativos</span>
                                <span class="about-value">${content.alternative_titles}</span>
                            </div>` : ''}
                            <div class="about-row">
                                <span class="about-label">Temporadas</span>
                                <span class="about-value">${totalSeasons} Temporada${totalSeasons !== 1 ? 's' : ''}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Géneros</span>
                                <span class="about-value">${genresText || 'N/A'}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Año</span>
                                <span class="about-value">${releaseYear}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Duración</span>
                                <span class="about-value">${duration}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Rating</span>
                                <span class="about-value">${rating !== 'N/A' ? `${rating} ★` : 'N/A'}</span>
                            </div>
                            <div class="about-row">
                                <span class="about-label">Idiomas</span>
                                <div class="about-value" style="display: flex; flex-wrap: wrap; gap: 6px;">${languagesHtml}</div>
                            </div>
                        </div>
                    </div>
                `}
            `;
        };

        window.switchDetailsTab = function(tabName) {
            const tabs = document.querySelectorAll('.details-nav-tab');
            tabs.forEach(t => {
                if (t.getAttribute('data-tab') === tabName) {
                    t.classList.add('active');
                } else {
                    t.classList.remove('active');
                }
            });

            const panels = document.querySelectorAll('.details-tab-content');
            panels.forEach(p => {
                if (p.id === `details-tab-${tabName}`) {
                    p.style.display = 'block';
                } else {
                    p.style.display = 'none';
                }
            });
        };

        function renderGrid() {
            let filtered = allItems;

            if (currentType === 'favoritos') {
                const favs = getFavorites();
                filtered = allItems.filter(i => favs.includes(i.id));
            } else {
                filtered = allItems.filter(i => i._baseType === currentType);
            }

            // Filter by currentGenre
            if (currentGenre && currentType !== 'favoritos') {
                filtered = filtered.filter(i => {
                    if (i.genero && Array.isArray(i.genero)) {
                        return i.genero.some(cat => cat.toLowerCase() === currentGenre.toLowerCase());
                    }
                    return false;
                });
            }

            if (filtered.length === 0) {
                contentGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888; padding: 40px;">No se encontró contenido.</div>';
                return;
            }

            contentGrid.classList.remove('backdrop-layout');
            const sliced = filtered.slice(0, displayedLimit);
            contentGrid.innerHTML = sliced.map(item => renderPosterCard(item)).join('');
        }

        let loadingMore = false;
        window.addEventListener('scroll', () => {
            if (contentGrid.style.display === 'none') return;
            if (loadingMore) return;

            // Si el scroll está cerca del fondo, cargamos más elementos
            if ((window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 400) {
                let filtered = allItems;
                if (currentType === 'favoritos') {
                    const favs = getFavorites();
                    filtered = allItems.filter(i => favs.includes(i.id));
                } else {
                    filtered = allItems.filter(i => i._baseType === currentType);
                }
                if (currentGenre && currentType !== 'favoritos') {
                    filtered = filtered.filter(i => {
                        if (i.genero && Array.isArray(i.genero)) {
                            return i.genero.some(cat => cat.toLowerCase() === currentGenre.toLowerCase());
                        }
                        return false;
                    });
                }

                if (displayedLimit < filtered.length) {
                    loadingMore = true;
                    setTimeout(() => {
                        displayedLimit += 30;
                        renderGrid();
                        loadingMore = false;
                    }, 100);
                }
            }
        });

        async function loadContent() {
            if (!contentGrid) return;

            if (isLoaded) {
                displayedLimit = 30;
                renderGrid();
                return;
            }

            contentGrid.innerHTML = renderSkeletons(16);

            try {
                // Fetch ALL entries from Blogger API v3
                allItems = [];
                const bloggerApiUrl = String(window.MOVISE_BLOGGER_API_URL || '').replace(/\/+$/, '');
                const bloggerApiKey = window.MOVISE_BLOGGER_API_KEY;
                const bloggerUrl = window.MOVISE_BLOGGER_URL;
                if (!bloggerApiUrl || !bloggerApiKey || !bloggerUrl) {
                    throw new Error('Configura MOVISE_BLOGGER_API_URL, MOVISE_BLOGGER_API_KEY y MOVISE_BLOGGER_URL en movise-template.html.');
                }

                // Get Blog ID dynamically from url
                const blogUrlRes = await fetch(`${bloggerApiUrl}/blogs/byurl?url=${encodeURIComponent(bloggerUrl)}&key=${encodeURIComponent(bloggerApiKey)}`);
                if (!blogUrlRes.ok) {
                    throw new Error('Error al obtener la ID del Blog de la API de Blogger: ' + blogUrlRes.statusText);
                }
                const blogInfo = await blogUrlRes.json();
                const blogId = blogInfo.id;

                let nextPageToken = '';
                let hasMore = true;

                while (hasMore) {
                    let postsUrl = `${bloggerApiUrl}/blogs/${encodeURIComponent(blogId)}/posts?key=${encodeURIComponent(bloggerApiKey)}&maxResults=500&fetchBodies=true&fetchImages=true`;
                    if (nextPageToken) {
                        postsUrl += `&pageToken=${nextPageToken}`;
                    }

                    const postsRes = await fetch(postsUrl);
                    if (!postsRes.ok) {
                        throw new Error('Error al obtener las entradas de la API de Blogger: ' + postsRes.statusText);
                    }
                    const postsData = await postsRes.json();

                    if (postsData && postsData.items && postsData.items.length > 0) {
                        const entries = postsData.items;
                        entries.forEach(entry => {
                            const categories = entry.labels || [];

                            // Determine type: 'movie' or 'serie'
                            let baseType = 'movie';
                            if (categories.some(c => c.toLowerCase() === 'series' || c.toLowerCase() === 'serie')) {
                                baseType = 'serie';
                            } else if (categories.some(c => c.toLowerCase() === 'peliculas' || c.toLowerCase() === 'pelicula')) {
                                baseType = 'movie';
                            }

                            const contentHtml = entry.content || '';
                            const tempDiv = document.createElement('div');
                            tempDiv.innerHTML = contentHtml.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/div>/gi, '\n');

                            // Parse pure JS post data
                            let jsData = {};
                            try {
                                const scripts = Array.from(tempDiv.querySelectorAll('script'));
                                const rawCode = (scripts.length > 0 ? scripts.map(s => s.textContent).join('\n') : tempDiv.textContent).replace(/<!--[\s\S]*?-->/g, '').replace(/\u00a0/g, ' ').trim();
                                if (rawCode) {
                                    jsData = new Function(`
                                        ${rawCode};
                                        return {
                                            title: typeof title !== 'undefined' ? title : undefined,
                                            alternative_titles: typeof alternative_titles !== 'undefined' ? alternative_titles : (typeof alternativeTitles !== 'undefined' ? alternativeTitles : undefined),
                                            sinopsis: typeof sinopsis !== 'undefined' ? sinopsis : (typeof synopsis !== 'undefined' ? synopsis : undefined),
                                            poster: typeof poster !== 'undefined' ? poster : undefined,
                                            backdrop: typeof backdrop !== 'undefined' ? backdrop : undefined,
                                            duration: typeof duration !== 'undefined' ? duration : undefined,
                                            genres: typeof genres !== 'undefined' ? genres : undefined,
                                            category: typeof category !== 'undefined' ? category : undefined,
                                            rating: typeof rating !== 'undefined' ? rating : undefined,
                                            trailer: typeof trailer !== 'undefined' ? trailer : undefined,
                                            year: typeof year !== 'undefined' ? year : undefined,
                                            seasons: typeof seasons !== 'undefined' ? seasons : (typeof seriesMeta !== 'undefined' && seriesMeta ? seriesMeta.seasons : undefined),
                                            episodes: typeof episodes !== 'undefined' ? episodes : undefined,
                                            servers: typeof servers !== 'undefined' ? servers : (typeof videoServers !== 'undefined' ? videoServers : (typeof _SV_LINKS !== 'undefined' ? _SV_LINKS : undefined))
                                        };
                                    `)() || {};
                                }
                            } catch (e) {
                                console.warn("Error parsing JS data for post " + (entry.title || ''), e);
                            }

                            const postDetailsUl = tempDiv.querySelector('ul.post-details');
                            if (postDetailsUl) {
                                const getLiAttr = (attr) => { const li = postDetailsUl.querySelector(`li[${attr}]`); return li ? (li.getAttribute(attr) || '').trim() : ''; };
                                if (!jsData.title) jsData.title = getLiAttr('data') || getLiAttr('data-title') || undefined;
                                if (!jsData.alternative_titles) jsData.alternative_titles = getLiAttr('data-original-title') || undefined;
                                if (!jsData.duration) jsData.duration = getLiAttr('data-duartion') || getLiAttr('data-duration') || undefined;
                                if (!jsData.year) jsData.year = getLiAttr('data-year') || undefined;
                                if (!jsData.genres) jsData.genres = getLiAttr('data-genres') || undefined;
                                if (!jsData.backdrop) jsData.backdrop = (postDetailsUl.getAttribute('data-backdrop') || '').trim() || undefined;
                                if (!jsData.rating) jsData.rating = (postDetailsUl.getAttribute('data-imdb') || '').trim() || undefined;
                                const ytId = (postDetailsUl.getAttribute('data-youtube-id') || '').trim();
                                if (!jsData.trailer && ytId) jsData.trailer = ytId.startsWith('http') ? ytId : `https://www.youtube.com/embed/${ytId}`;
                            }
                            const tmdbSynEl = tempDiv.querySelector('#tmdb-synopsis');
                            if (!jsData.sinopsis && tmdbSynEl && tmdbSynEl.textContent.trim()) { jsData.sinopsis = tmdbSynEl.textContent.trim(); }
                            if (Array.isArray(jsData.servers)) {
                                jsData.servers = jsData.servers.map(s => ({
                                    server: s.server || s.name || 'Servidor',
                                    language: String(s.language || s.lang || '1'),
                                    type: s.type || s.quality || 'embed',
                                    url: String(s.url || '').startsWith('//') ? ('https:' + s.url) : String(s.url || '')
                                }));
                            }

                            if (jsData.category) {
                                const catLower = String(jsData.category).toLowerCase();
                                if (catLower.includes('serie')) {
                                    baseType = 'serie';
                                } else if (catLower.includes('peli') || catLower.includes('movie')) {
                                    baseType = 'movie';
                                }
                            }

                            // Title & Alternative Titles
                            const title = jsData.title || entry.title || '';
                            const altTitles = Array.isArray(jsData.alternative_titles)
                                ? jsData.alternative_titles.join(', ')
                                : (jsData.alternative_titles || '');

                            // Poster
                            const posterImg = tempDiv.querySelector('.movie-poster');
                            let posterUrl = jsData.poster || (posterImg ? posterImg.getAttribute('src') : '');
                            if (!posterUrl) {
                                const firstImg = tempDiv.querySelector('img');
                                posterUrl = firstImg ? firstImg.getAttribute('src') : '';
                            }
                            posterUrl = getHighQualityPosterUrl(posterUrl);

                            // Backdrop
                            let backdropUrl = jsData.backdrop || '';
                            if (!backdropUrl) {
                                const backdropEl = tempDiv.querySelector('.movie-backdrop-header');
                                if (backdropEl) {
                                    const bgImg = backdropEl.style.backgroundImage || backdropEl.style.background;
                                    const match = bgImg.match(/url\(['"]?(.*?)['"]?\)/);
                                    if (match) backdropUrl = match[1];
                                }
                            }
                            if (!backdropUrl) {
                                backdropUrl = posterUrl;
                            } else {
                                backdropUrl = getHighQualityBackdropUrl(backdropUrl);
                            }

                            // Synopsis, Duration, Rating & Trailer
                            const summaryEl = tempDiv.querySelector('.movie-summary');
                            const synopsis = jsData.sinopsis || (summaryEl ? summaryEl.textContent.trim() : 'Sin descripción disponible.');
                            const duration = jsData.duration || 'N/A';
                            const rating = jsData.rating ? String(jsData.rating) : 'N/A';
                            const trailer = jsData.trailer || '';

                            // Year
                            let year = jsData.year ? String(jsData.year) : 'N/A';
                            if (year === 'N/A') {
                                const yearCat = categories.find(c => /^\d{4}$/.test(c));
                                if (yearCat) {
                                    year = yearCat;
                                } else {
                                    const foundYear = categories.find(c => /\b(19|20)\d{2}\b/.test(c));
                                    if (foundYear) year = foundYear;
                                }
                            }

                            // Extract movie servers or series seasons/episodes
                            let servidores = [];
                            let seasons = null;

                            if (Array.isArray(jsData.servers)) {
                                servidores = jsData.servers;
                            }

                            if (jsData.seasons) {
                                if (Array.isArray(jsData.seasons)) {
                                    seasons = {};
                                    jsData.seasons.forEach((s, idx) => {
                                        const sNum = String(s.season || (idx + 1));
                                        seasons[sNum] = s.episodes || [];
                                    });
                                    baseType = 'serie';
                                } else if (typeof jsData.seasons === 'object') {
                                    seasons = {};
                                    Object.keys(jsData.seasons).forEach(k => {
                                        const val = jsData.seasons[k];
                                        seasons[k] = Array.isArray(val) ? val : (val && val.episodes ? val.episodes : []);
                                    });
                                    baseType = 'serie';
                                } else if (Array.isArray(jsData.episodes)) {
                                    seasons = { [String(jsData.seasons)]: jsData.episodes };
                                    baseType = 'serie';
                                }
                            } else if (Array.isArray(jsData.episodes)) {
                                seasons = { "1": jsData.episodes };
                                baseType = 'serie';
                            }

                            // Combine genres from JS and Blogger labels
                            const labelGenres = categories.filter(c => {
                                const lc = c.toLowerCase();
                                return lc !== 'peliculas' && lc !== 'pelicula' && lc !== 'series' && lc !== 'serie' && !/^\d{4}$/.test(c);
                            });
                            let jsGenres = [];
                            if (Array.isArray(jsData.genres)) {
                                jsGenres = jsData.genres;
                            } else if (typeof jsData.genres === 'string' && jsData.genres.trim()) {
                                jsGenres = jsData.genres.split(',').map(g => g.trim()).filter(Boolean);
                            }
                            const genres = Array.from(new Set([...jsGenres, ...labelGenres]));

                            allItems.push({
                                id: entry.id || Math.random().toString(36).substring(7),
                                titulo: title,
                                alternative_titles: altTitles,
                                _baseType: baseType,
                                category: jsData.category || (baseType === 'serie' ? 'Serie' : 'Película'),
                                poster_url: posterUrl,
                                backdrop_url: backdropUrl,
                                sinopsis: synopsis,
                                duration: duration,
                                rating: rating,
                                trailer: trailer,
                                año: year,
                                genero: genres,
                                servidores: servidores,
                                seasons: seasons
                            });
                        });

                        nextPageToken = postsData.nextPageToken;
                        if (!nextPageToken) {
                            hasMore = false;
                        }
                    } else {
                        hasMore = false;
                    }
                }

                isLoaded = true;
                displayedLimit = 30;
                renderGrid();

            } catch (error) {
                console.error("Error fetching content from Blogger API:", error);
                contentGrid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; color: #f87171; padding: 40px; font-size: 14px;">Error: ${error.message || 'No se pudo conectar a la API de Blogger.'}</div>`;
            }
        }

        genresBar.addEventListener('click', (e) => {
            if (e.target.classList.contains('genre-chip')) {
                currentGenre = e.target.getAttribute('data-genre');
                document.querySelectorAll('.genre-chip').forEach(c => c.classList.remove('active'));
                e.target.classList.add('active');
                displayedLimit = 30;
                renderGrid();
            }
        });

        searchBtn.addEventListener('click', () => showSearch());

        const searchInput = document.getElementById('searchInput');
        const clearSearchBtn = document.getElementById('clearSearchBtn');
        const searchGrid = document.getElementById('searchGrid');
        const searchTabs = document.querySelectorAll('.search-tab');
        let currentSearchType = 'movie';

        searchTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                searchTabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                currentSearchType = tab.getAttribute('data-search-type');
                performSearch();
            });
        });

        searchInput.addEventListener('input', () => {
            clearSearchBtn.style.display = searchInput.value.length > 0 ? 'block' : 'none';
            performSearch();
        });

        clearSearchBtn.addEventListener('click', () => {
            searchInput.value = '';
            clearSearchBtn.style.display = 'none';
            performSearch();
            searchInput.focus();
        });

        function performSearch() {
            const queryText = searchInput.value.trim().toLowerCase();
            if (queryText.length === 0) {
                searchGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888; padding: 40px;">Escribe para buscar...</div>';
                return;
            }

            // Fast local search
            const results = allItems.filter(item => {
                const matchTitle = item.titulo && item.titulo.toLowerCase().includes(queryText);
                const matchAlt = item.alternative_titles && item.alternative_titles.toLowerCase().includes(queryText);
                return item._baseType === currentSearchType && (matchTitle || matchAlt);
            });

            if (results.length === 0) {
                searchGrid.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888; padding: 40px;">No se encontraron resultados.</div>';
                return;
            }

            searchGrid.innerHTML = results.map(item => renderPosterCard(item)).join('');
        }

        const moreModal = document.getElementById('moreModal');
        moreBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            moreModal.classList.toggle('active');
        });

        document.addEventListener('click', (e) => {
            if (!moreModal.contains(e.target) && e.target !== moreBtn) moreModal.classList.remove('active');
        });

        document.getElementById('shareAppBtn').addEventListener('click', () => {
            moreModal.classList.remove('active');
            window.open('https://play.google.com/store/apps/details?id=com.movise.app', '_blank');
        });

        document.getElementById('settingsBtn').addEventListener('click', () => {
            moreModal.classList.remove('active');
            showSettings();
        });

        const posterSizeRow = document.getElementById('posterSizeRow');
        const posterSizeModal = document.getElementById('posterSizeModal');
        const closePosterModalBtn = document.getElementById('closePosterModalBtn');
        const currentPosterSizeText = document.getElementById('currentPosterSize');
        const sizeRadios = document.querySelectorAll('input[name="posterSize"]');
        const recommendedPlayerToggle = document.getElementById('recommendedPlayerToggle');

        const savedPosterSize = safeStorage.getItem('posterSize') || 'small';
        applyPosterSize(savedPosterSize);
        const savedRadio = document.querySelector(`input[name="posterSize"][value="${savedPosterSize}"]`);
        if (savedRadio) savedRadio.checked = true;

        posterSizeRow.addEventListener('click', (e) => {
            e.stopPropagation();
            posterSizeModal.classList.add('active');
        });

        closePosterModalBtn.addEventListener('click', () => posterSizeModal.classList.remove('active'));

        sizeRadios.forEach(radio => {
            radio.addEventListener('change', (e) => {
                const newSize = e.target.value;
                safeStorage.setItem('posterSize', newSize);
                applyPosterSize(newSize);
                setTimeout(() => { posterSizeModal.classList.remove('active'); }, 150);
            });
        });

        function applyPosterSize(size) {
            if (size === 'large') {
                contentGrid.classList.add('size-large');
                contentGrid.classList.remove('size-small');
                searchGrid.classList.add('size-large');
                searchGrid.classList.remove('size-small');
                currentPosterSizeText.textContent = 'Grandes';
            } else {
                contentGrid.classList.remove('size-large');
                contentGrid.classList.add('size-small');
                searchGrid.classList.remove('size-large');
                searchGrid.classList.add('size-small');
                currentPosterSizeText.textContent = 'Pequeñas';
            }
        }

        // ==========================================
        // Sistema de Usuarios Anónimos y Firebase Auth / Firestore
        // ==========================================
        let firebaseDb = null;
        let googleAuthProvider = null;

        try {
            if (typeof firebase !== 'undefined') {
                if (!firebase.apps.length) {
                    firebase.initializeApp(window.MOVISE_FIREBASE_CONFIG);
                }
                firebaseAuth = firebase.auth();
                firebaseAuth.languageCode = 'es';
                googleAuthProvider = new firebase.auth.GoogleAuthProvider();
                if (typeof firebase.firestore === 'function') {
                    firebaseDb = firebase.firestore();
                    try {
                        firebaseDb.settings({ experimentalAutoDetectLongPolling: true, merge: true });
                    } catch (e) {}
                }
            }
        } catch (err) {
            console.error('Error al inicializar Firebase:', err);
        }

        function withFirestoreTimeout(promise, ms = 3500) {
            return Promise.race([
                promise,
                new Promise((_, reject) => setTimeout(() => reject(new Error('FIRESTORE_TIMEOUT')), ms))
            ]);
        }

        let currentUserProfile = null;
        const DEFAULT_AVATAR_URL = '';
        const authModalOverlay = document.getElementById('authModalOverlay');
        const authModalTitle = document.getElementById('authModalTitle');
        const authModalCloseBtn = document.getElementById('authModalCloseBtn');
        const authTabs = document.getElementById('authTabs');
        const authAlert = document.getElementById('authAlert');
        const signInForm = document.getElementById('signInForm');
        const signUpForm = document.getElementById('signUpForm');
        const updatePasswordForm = document.getElementById('updatePasswordForm');
        const googleAuthSection = document.getElementById('googleAuthSection');
        const authMenuBtn = document.getElementById('authMenuBtn');

        function isGoogleUser(user) {
            if (!user || !Array.isArray(user.providerData)) return false;
            return user.providerData.some(p => p && p.providerId === 'google.com');
        }

        function hasEmailAndGoogleProviders(user) {
            const providers = user && Array.isArray(user.providerData) ? user.providerData : [];
            return providers.some(provider => provider && provider.providerId === 'password')
                && providers.some(provider => provider && provider.providerId === 'google.com');
        }

        let notifiedDualProviderUid = null;

        // Sincronizar datos del usuario y favoritos con Firebase (Firestore + Auth Profile)
        let firestoreAvailable = true;
        async function syncUserWithFirebase(user) {
            if (!user || pendingPasswordUpgrade) return;

            const localFavs = getFavorites();
            const googleAccount = isGoogleUser(user);
            const fallbackUsername = user.displayName || (user.email ? user.email.split('@')[0] : 'Usuario');

            // Actualizar perfil local e interfaz de inmediato sin esperar a Firestore
            currentUserProfile = {
                usuario: fallbackUsername,
                fotoPerfil: user.photoURL || DEFAULT_AVATAR_URL
            };
            updateUserUI(user);

            let remoteData = null;
            if (firebaseDb && firestoreAvailable) {
                try {
                    const docRef = firebaseDb.collection('users').doc(user.uid);
                    const snap = await withFirestoreTimeout(docRef.get(), 3500);
                    if (snap && snap.exists) {
                        remoteData = snap.data() || null;
                    }
                } catch (err) {
                    firestoreAvailable = false;
                }
            }

            const remoteFavs = (remoteData && Array.isArray(remoteData.favoritos)) ? remoteData.favoritos : [];
            const mergedFavs = Array.from(new Set([...remoteFavs, ...localFavs]));
            safeStorage.setItem('favoritos', JSON.stringify(mergedFavs));
            updateFavoriteButton();
            if (currentType === 'favoritos') {
                renderGrid();
            }

            if (googleAccount) {
                // Si inicia sesión con Google: se guarda en Firebase (usuario, favoritos)
                const usuario = user.displayName || (remoteData && remoteData.usuario) || fallbackUsername;
                currentUserProfile = {
                    usuario: usuario,
                    fotoPerfil: user.photoURL || DEFAULT_AVATAR_URL
                };

                if (firebaseDb && firestoreAvailable) {
                    withFirestoreTimeout(
                        firebaseDb.collection('users').doc(user.uid).set({
                            usuario: usuario,
                            favoritos: mergedFavs
                        }, { merge: true }),
                        3500
                    ).catch(() => {});
                }
            } else {
                // Si inicia sesión con correo y contraseña: se guarda en Firebase (usuario, foto de perfil, favoritos)
                const usuario = (remoteData && remoteData.usuario) || user.displayName || fallbackUsername;
                const fotoPerfil = (remoteData && remoteData.fotoPerfil) || user.photoURL || '';

                currentUserProfile = { usuario, fotoPerfil: fotoPerfil || DEFAULT_AVATAR_URL };

                if (user.displayName !== usuario || (fotoPerfil && user.photoURL !== fotoPerfil)) {
                    try {
                        const profileUpdate = { displayName: usuario };
                        if (fotoPerfil) profileUpdate.photoURL = fotoPerfil;
                        await user.updateProfile(profileUpdate);
                    } catch (err) {}
                }

                if (firebaseDb && firestoreAvailable) {
                    const profileData = { usuario, favoritos: mergedFavs };
                    if (fotoPerfil) profileData.fotoPerfil = fotoPerfil;
                    withFirestoreTimeout(
                        firebaseDb.collection('users').doc(user.uid).set(profileData, { merge: true }),
                        3500
                    ).catch(() => {});
                }
            }

            updateUserUI(user);
        }

        window.syncFavoritesToFirebase = async function(favsList) {
            const favs = Array.isArray(favsList) ? favsList : getFavorites();
            if (!firebaseAuth || !firebaseAuth.currentUser || !firebaseDb || !firestoreAvailable || pendingPasswordUpgrade) return;
            const user = firebaseAuth.currentUser;
            const googleAccount = isGoogleUser(user);
            const payload = {
                usuario: (currentUserProfile && currentUserProfile.usuario) || user.displayName || (user.email ? user.email.split('@')[0] : 'Usuario'),
                favoritos: favs
            };
            const fotoPerfil = (currentUserProfile && currentUserProfile.fotoPerfil) || user.photoURL;
            if (!googleAccount && fotoPerfil && fotoPerfil !== DEFAULT_AVATAR_URL) {
                payload.fotoPerfil = fotoPerfil;
            }

            withFirestoreTimeout(
                firebaseDb.collection('users').doc(user.uid).set(payload, { merge: true }),
                3500
            ).catch(() => {});
        };

        // Validación de requisitos de contraseña según login_request.txt:
        // - Exigir caracteres en mayúscula
        // - Exigir caracteres en minúscula
        // - Exigir caracteres especiales
        // - Exigir caracteres numéricos
        // - Longitud mínima de la contraseña de 8 caracteres
        function validatePasswordRequirements(password) {
            const pwd = String(password || '');
            const checks = {
                length: pwd.length >= 8,
                upper: /[A-Z]/.test(pwd),
                lower: /[a-z]/.test(pwd),
                number: /[0-9]/.test(pwd),
                special: /[^A-Za-z0-9]/.test(pwd)
            };
            const valid = checks.length && checks.upper && checks.lower && checks.number && checks.special;
            return { valid, checks };
        }

        function updatePasswordChecklistUI(containerId, password) {
            const container = document.getElementById(containerId);
            if (!container) return;
            const { checks } = validatePasswordRequirements(password);
            Object.keys(checks).forEach(key => {
                const item = container.querySelector(`[data-req="${key}"]`);
                if (item) {
                    const isMet = checks[key];
                    item.classList.toggle('met', isMet);
                    const icon = item.querySelector('i');
                    if (icon) {
                        icon.textContent = isMet ? 'check_circle' : 'radio_button_unchecked';
                    }
                }
            });
        }

        const newPasswordInput = document.getElementById('new-password');
        if (newPasswordInput) {
            newPasswordInput.addEventListener('input', (e) => {
                updatePasswordChecklistUI('signupPwdReqs', e.target.value);
            });
        }

        const updateNewPasswordInput = document.getElementById('update-new-password');
        if (updateNewPasswordInput) {
            updateNewPasswordInput.addEventListener('input', (e) => {
                updatePasswordChecklistUI('updatePwdReqs', e.target.value);
            });
        }

        window.togglePasswordVisibility = function(inputId, btn) {
            const input = document.getElementById(inputId);
            if (!input) return;
            const icon = btn.querySelector('i');
            if (input.type === 'password') {
                input.type = 'text';
                if (icon) icon.textContent = 'visibility_off';
            } else {
                input.type = 'password';
                if (icon) icon.textContent = 'visibility';
            }
        };

        function showAuthAlert(message, type = 'error') {
            if (!authAlert) return;
            if (!message) {
                authAlert.className = 'auth-alert';
                authAlert.textContent = '';
                return;
            }
            authAlert.className = `auth-alert ${type}`;
            authAlert.textContent = message;
        }

        let appToastTimer = null;
        let appToastResetTimer = null;
        function showAppToast(message, durationMs = 2800) {
            const toast = document.getElementById('loadingToast');
            if (!toast) return;
            const loader = toast.querySelector('.toast-loader');
            const span = toast.querySelector('span');
            if (loader) loader.style.display = 'none';
            if (span) span.textContent = message;

            if (appToastTimer) clearTimeout(appToastTimer);
            if (appToastResetTimer) clearTimeout(appToastResetTimer);

            toast.classList.add('show');
            appToastTimer = setTimeout(() => {
                toast.classList.remove('show');
                appToastResetTimer = setTimeout(() => {
                    if (loader) loader.style.display = '';
                    if (span) span.textContent = 'Cargando servidores...';
                }, 300);
            }, durationMs);
        }

        window.switchAuthTab = function(tabName) {
            if (pendingPasswordUpgrade) return;
            showAuthAlert('');
            document.querySelectorAll('.auth-tab').forEach(btn => {
                btn.classList.toggle('active', btn.getAttribute('data-auth-tab') === tabName);
            });

            authTabs.style.display = 'flex';
            googleAuthSection.style.display = 'block';
            authModalCloseBtn.style.display = 'flex';
            updatePasswordForm.style.display = 'none';

            if (tabName === 'signup') {
                authModalTitle.textContent = 'Crear Cuenta';
                signInForm.style.display = 'none';
                signUpForm.style.display = 'flex';
            } else {
                authModalTitle.textContent = 'Iniciar Sesión';
                signUpForm.style.display = 'none';
                signInForm.style.display = 'flex';
            }
        };

        function showForcedPasswordUpdateView() {
            pendingPasswordUpgrade = true;
            authModalTitle.textContent = 'Actualizar Contraseña';
            authTabs.style.display = 'none';
            signInForm.style.display = 'none';
            signUpForm.style.display = 'none';
            googleAuthSection.style.display = 'none';
            authModalCloseBtn.style.display = 'none';
            updatePasswordForm.style.display = 'flex';
            if (updateNewPasswordInput) {
                updateNewPasswordInput.value = '';
                updatePasswordChecklistUI('updatePwdReqs', '');
            }
            showAuthAlert(
                'Por motivos de seguridad, es obligatorio actualizar tu contraseña durante el acceso para cumplir con todos los requisitos.',
                'info'
            );
            authModalOverlay.classList.add('active');
        }

        window.openAuthModal = function(initialTab = 'signin') {
            toggleSidebar(false);
            moreModal.classList.remove('active');
            if (pendingPasswordUpgrade) {
                showForcedPasswordUpdateView();
                return;
            }
            switchAuthTab(initialTab);
            authModalOverlay.classList.add('active');
        };

        window.closeAuthModal = function() {
            if (pendingPasswordUpgrade) return;
            authModalOverlay.classList.remove('active');
            showAuthAlert('');
        };

        authModalOverlay.addEventListener('click', (e) => {
            if (e.target === authModalOverlay && !pendingPasswordUpgrade) {
                closeAuthModal();
            }
        });

        function formatFirebaseAuthError(error) {
            const code = (error && error.code) ? String(error.code) : '';
            const msg = (error && error.message) ? String(error.message) : '';

            if (code === 'auth/invalid-email') return 'El formato del correo electrónico no es válido.';
            if (code === 'auth/user-disabled') return 'Esta cuenta de usuario ha sido deshabilitada.';
            if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
                return 'Correo electrónico o contraseña incorrectos.';
            }
            if (code === 'auth/email-already-in-use') return 'Este correo electrónico ya está registrado. Inicia sesión.';
            if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements' || msg.includes('PASSWORD_DOES_NOT_MEET_REQUIREMENTS')) {
                return 'La contraseña no cumple con los requisitos: mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial.';
            }
            if (code === 'auth/too-many-requests') return 'Demasiados intentos fallidos. Inténtalo de nuevo más tarde.';
            if (code === 'auth/popup-closed-by-user') return 'Se cerró la ventana de acceso con Google antes de completar el proceso.';
            if (code === 'auth/network-request-failed') return 'Error de red. Verifica tu conexión a internet.';
            if (code === 'auth/requires-recent-login') return 'Por seguridad, vuelve a iniciar sesión para cambiar tu contraseña.';
            return msg || 'Ocurrió un error en la autenticación.';
        }

        // Inicio de sesión con Correo y Contraseña
        signInForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!firebaseAuth) {
                showAuthAlert('Firebase Auth no está disponible.');
                return;
            }

            const email = document.getElementById('signin-email').value.trim();
            const password = document.getElementById('current-password').value;
            const submitBtn = document.getElementById('signInSubmitBtn');

            showAuthAlert('');
            submitBtn.disabled = true;

            try {
                const cred = await firebaseAuth.signInWithEmailAndPassword(email, password);

                // Forzar la actualización durante el acceso si la contraseña actual no cumple los requisitos
                const validation = validatePasswordRequirements(password);
                if (!validation.valid) {
                    showForcedPasswordUpdateView();
                } else {
                    signInForm.reset();
                    closeAuthModal();
                    if (cred && cred.user) {
                        updateUserUI(cred.user);
                        syncUserWithFirebase(cred.user);
                    }
                    showAppToast('Sesión iniciada correctamente');
                }
            } catch (error) {
                console.error('Error en inicio de sesión:', error);
                showAuthAlert(formatFirebaseAuthError(error), 'error');
            } finally {
                submitBtn.disabled = false;
            }
        });

        // Registro con Correo y Contraseña
        signUpForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!firebaseAuth) {
                showAuthAlert('Firebase Auth no está disponible.');
                return;
            }

            const email = document.getElementById('signup-email').value.trim();
            const password = document.getElementById('new-password').value;
            const submitBtn = document.getElementById('signUpSubmitBtn');

            const validation = validatePasswordRequirements(password);
            if (!validation.valid) {
                showAuthAlert('La contraseña debe tener al menos 8 caracteres e incluir mayúsculas, minúsculas, números y caracteres especiales.', 'error');
                return;
            }

            showAuthAlert('');
            submitBtn.disabled = true;

            try {
                const cred = await firebaseAuth.createUserWithEmailAndPassword(email, password);
                signUpForm.reset();
                updatePasswordChecklistUI('signupPwdReqs', '');
                closeAuthModal();
                if (cred && cred.user) {
                    updateUserUI(cred.user);
                    syncUserWithFirebase(cred.user);
                }
                showAppToast('Cuenta creada e iniciada correctamente');
            } catch (error) {
                console.error('Error en registro:', error);
                showAuthAlert(formatFirebaseAuthError(error), 'error');
            } finally {
                submitBtn.disabled = false;
            }
        });

        // Actualizar contraseña forzada durante el acceso
        updatePasswordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!firebaseAuth || !firebaseAuth.currentUser) {
                pendingPasswordUpgrade = false;
                closeAuthModal();
                return;
            }

            const newPassword = document.getElementById('update-new-password').value;
            const submitBtn = document.getElementById('updatePwdSubmitBtn');

            const validation = validatePasswordRequirements(newPassword);
            if (!validation.valid) {
                showAuthAlert('La nueva contraseña debe cumplir todos los requisitos indicados abajo.', 'error');
                return;
            }

            submitBtn.disabled = true;
            try {
                await firebaseAuth.currentUser.updatePassword(newPassword);
                pendingPasswordUpgrade = false;
                updatePasswordForm.reset();
                updatePasswordChecklistUI('updatePwdReqs', '');
                closeAuthModal();
                updateUserUI(firebaseAuth.currentUser);
                syncUserWithFirebase(firebaseAuth.currentUser);
                showAppToast('Contraseña actualizada correctamente');
            } catch (error) {
                console.error('Error al actualizar contraseña:', error);
                showAuthAlert(formatFirebaseAuthError(error), 'error');
            } finally {
                submitBtn.disabled = false;
            }
        });

        window.cancelForcedPasswordUpdate = async function() {
            pendingPasswordUpgrade = false;
            if (firebaseAuth) {
                await firebaseAuth.signOut();
            }
            closeAuthModal();
            showAppToast('Sesión cerrada');
        };

        // Acceso con Google
        window.signInWithGoogle = async function() {
            if (!firebaseAuth || !googleAuthProvider) {
                showAuthAlert('Firebase Auth no está disponible.');
                return;
            }

            showAuthAlert('');
            const googleBtn = document.getElementById('googleSignInBtn');
            if (googleBtn) googleBtn.disabled = true;

            try {
                const cred = await firebaseAuth.signInWithPopup(googleAuthProvider);
                closeAuthModal();
                if (cred && cred.user) {
                    updateUserUI(cred.user);
                    syncUserWithFirebase(cred.user);
                }
                showAppToast('Sesión iniciada con Google');
            } catch (error) {
                if (error && (error.code === 'auth/popup-blocked' || error.code === 'auth/operation-not-supported-in-this-environment')) {
                    try {
                        await firebaseAuth.signInWithRedirect(googleAuthProvider);
                        return;
                    } catch (redirErr) {
                        showAuthAlert(formatFirebaseAuthError(redirErr), 'error');
                    }
                } else {
                    console.error('Error en Google Sign-In:', error);
                    showAuthAlert(formatFirebaseAuthError(error), 'error');
                }
            } finally {
                if (googleBtn) googleBtn.disabled = false;
            }
        };

        // Recuperación de contraseña
        window.handleForgotPassword = async function() {
            if (!firebaseAuth) return;
            const emailInput = document.getElementById('signin-email');
            const email = emailInput ? emailInput.value.trim() : '';

            if (!email) {
                showAuthAlert('Ingresa tu correo electrónico en el campo de arriba para enviarte el enlace de recuperación.', 'info');
                if (emailInput) emailInput.focus();
                return;
            }

            try {
                await firebaseAuth.sendPasswordResetEmail(email);
                showAuthAlert(`Se ha enviado un correo a ${email} para restablecer tu contraseña.`, 'success');
            } catch (error) {
                showAuthAlert(formatFirebaseAuthError(error), 'error');
            }
        };

        function updateUserUI(user) {
            const avatarEl = sidebarUserAvatar;
            const favoritesAvatarEl = document.getElementById('favoritesProfileAvatar');
            const favoritesNameEl = document.getElementById('favoritesProfileName');
            const favoritesEmailEl = document.getElementById('favoritesProfileEmail');
            const favoritesRegistrationEl = document.getElementById('favoritesProfileRegistration');
            const nameEl = document.getElementById('sidebarUserName');
            const emailEl = document.getElementById('sidebarUserEmail');
            const authIcon = document.getElementById('sidebarAuthIcon');
            const authText = document.getElementById('sidebarAuthText');
            const authBtn = document.getElementById('authMenuBtn');
            if (user && !pendingPasswordUpgrade) {
                if (hasEmailAndGoogleProviders(user) && notifiedDualProviderUid !== user.uid) {
                    notifiedDualProviderUid = user.uid;
                    showAppToast('Cuenta vinculada con correo y Google');
                }
                const googleAccount = typeof isGoogleUser === 'function' && isGoogleUser(user);
                const emailName = user.email ? user.email.split('@')[0] : 'Usuario';
                const displayName = googleAccount
                    ? (user.displayName || emailName)
                    : ((currentUserProfile && currentUserProfile.usuario) || user.displayName || emailName);
                const email = user.email || 'Cuenta verificada';
                const avatarSrc = googleAccount
                    ? (user.photoURL || (currentUserProfile && currentUserProfile.fotoPerfil) || DEFAULT_AVATAR_URL)
                    : ((currentUserProfile && currentUserProfile.fotoPerfil) || user.photoURL || DEFAULT_AVATAR_URL);

                renderSidebarAvatar(avatarEl, avatarSrc);
                renderSidebarAvatar(favoritesAvatarEl, avatarSrc);
                if (nameEl) nameEl.textContent = displayName;
                if (emailEl) {
                    emailEl.textContent = email;
                    emailEl.style.display = 'block';
                }
                if (favoritesNameEl) favoritesNameEl.textContent = displayName;
                if (favoritesEmailEl) favoritesEmailEl.textContent = email;
                if (favoritesRegistrationEl) {
                    const creationTime = user.metadata && user.metadata.creationTime;
                    const registrationDate = creationTime ? new Date(creationTime) : null;
                    favoritesRegistrationEl.textContent = registrationDate && !Number.isNaN(registrationDate.getTime())
                        ? `Se unió el ${registrationDate.toLocaleDateString('es-ES')}`
                        : '';
                }
                if (authIcon) authIcon.textContent = 'logout';
                if (authText) authText.textContent = 'Cerrar sesión';
                if (authBtn) authBtn.textContent = `Cerrar sesión (${displayName})`;
            } else {
                renderSidebarAvatar(avatarEl);
                renderSidebarAvatar(favoritesAvatarEl);
                if (nameEl) nameEl.textContent = 'Invitado';
                if (emailEl) {
                    emailEl.textContent = '';
                    emailEl.style.display = 'none';
                }
                if (favoritesNameEl) favoritesNameEl.textContent = 'Invitado';
                if (favoritesEmailEl) favoritesEmailEl.textContent = '';
                if (favoritesRegistrationEl) favoritesRegistrationEl.textContent = '';
                if (authIcon) authIcon.textContent = 'login';
                if (authText) authText.textContent = 'Iniciar sesión / Registro';
                if (authBtn) authBtn.textContent = 'Iniciar sesión';
            }
        }

        function renderSidebarAvatar(avatarEl, photoUrl = '') {
            if (!avatarEl) return;
            if (photoUrl) {
                const image = document.createElement('img');
                image.className = 'sidebar-avatar-image';
                image.alt = '';
                image.referrerPolicy = 'no-referrer';
                image.src = photoUrl;
                image.onerror = function() { renderSidebarAvatar(avatarEl); };
                avatarEl.textContent = '';
                avatarEl.appendChild(image);
                return;
            }

            const icon = document.createElement('i');
            icon.className = 'material-icons-round';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = 'account_circle';
            avatarEl.textContent = '';
            avatarEl.appendChild(icon);
        }

        function handleAuthMenuClick() {
            const mModal = document.getElementById('moreModal');
            if (mModal) mModal.classList.remove('active');
            if (firebaseAuth && firebaseAuth.currentUser && !pendingPasswordUpgrade) {
                if (confirm(`¿Deseas cerrar la sesión de ${firebaseAuth.currentUser.email || 'tu cuenta'}?`)) {
                    firebaseAuth.signOut().then(() => {
                        toggleSidebar(false);
                        showAppToast('Sesión cerrada');
                    });
                }
            } else {
                openAuthModal('signin');
            }
        }
        window.handleAuthMenuClick = handleAuthMenuClick;
        window.handleSidebarAuthAction = handleAuthMenuClick;

        // Mostrar el perfil de invitado hasta que se inicie sesión
        updateUserUI(null);

        if (authMenuBtn) {
            authMenuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                window.handleAuthMenuClick();
            });
        }

        if (firebaseAuth) {
            firebaseAuth.onAuthStateChanged((user) => {
                if (user && !pendingPasswordUpgrade) {
                    syncUserWithFirebase(user);
                } else {
                    updateUserUI(null);
                }
                if (currentType === 'favoritos') {
                    renderGrid();
                }
                if (detailsContainer.classList.contains('active') && currentContent && currentContent.seasons) {
                    window.openDetails(currentContent._baseType, currentContent.id);
                }
            });
        }