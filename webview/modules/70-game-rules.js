// webview/modules/70-game-rules.js

(function() {
    const rulesBtn = document.getElementById('game-rules-settings-btn');
    const rulesPanel = document.getElementById('game-rules-panel');
    const rulesClose = document.getElementById('game-rules-panel-close');
    const rulesBackdrop = document.getElementById('game-rules-backdrop');
    const rulesSavedToast = document.getElementById('game-rules-saved');

    const inputs = {
        enableRpgMechanics: document.getElementById('gr-enable-rpg'),
        enableStoryCombat: document.getElementById('gr-story-combat'),
        defaultMaxHp: document.getElementById('gr-default-hp'),
        defaultMaxMp: document.getElementById('gr-default-mp'),
        diceDifficulty: document.getElementById('gr-dice-diff'),
        skillCommentary: document.getElementById('gr-skill-commentary'),
        backgroundSimulation: document.getElementById('gr-bg-sim'),
        autoLorebookGrowth: document.getElementById('gr-auto-lore'),
        enableNpcRegistry: document.getElementById('gr-npc-registry'),
        enableWorldForge: document.getElementById('gr-world-forge'),
        enableEmergentSimulation: document.getElementById('gr-emergent-sim'),
        enableFactionReputation: document.getElementById('gr-faction-reputation'),
        enableCampaignKit: document.getElementById('gr-campaign-kit'),
        campaignKitId: document.getElementById('gr-campaign-kit-id'),
        enableWorldObservatory: document.getElementById('gr-world-observatory'),
        enableCommerce: document.getElementById('gr-commerce'),
        enableCommerceUi: document.getElementById('gr-commerce-ui'),
        economyProfile: document.getElementById('gr-economy-profile'),
        playerRole: document.getElementById('gr-player-role'),
        enableNpcAgency: document.getElementById('gr-npc-agency'),
        enableDomainMode: document.getElementById('gr-domain-mode'),
        enableDomainAudience: document.getElementById('gr-domain-audience'),
        enableDomainRivals: document.getElementById('gr-domain-rivals'),
        enableDomainMissions: document.getElementById('gr-domain-missions'),
        enableMassBattle: document.getElementById('gr-mass-battle'),
        enableGuildMode: document.getElementById('gr-guild-mode'),
        enableGuildRequests: document.getElementById('gr-guild-requests'),
        enableGuildParties: document.getElementById('gr-guild-parties'),
        enableNpcRelationships: document.getElementById('gr-npc-relationships'),
        enableTravelEncounters: document.getElementById('gr-travel-encounters'),
        travelEncounterDensity: document.getElementById('gr-travel-density'),
        simIntervalTurns: document.getElementById('gr-sim-interval'),
        protagonistControl: document.getElementById('gr-protagonist-control'),
        controlDialogue: document.getElementById('gr-control-dialogue'),
        controlThought: document.getElementById('gr-control-thought'),
        controlBody: document.getElementById('gr-control-body'),
        controlDaily: document.getElementById('gr-control-daily'),
        controlRomance: document.getElementById('gr-control-romance'),
        controlDecision: document.getElementById('gr-control-decision'),
        narrativeLength: document.getElementById('gr-narrative-length'),
        narrativeDialogue: document.getElementById('gr-narrative-dialogue'),
        narrativeDensity: document.getElementById('gr-narrative-density'),
        narrativePace: document.getElementById('gr-narrative-pace'),
        narrativeRepetition: document.getElementById('gr-narrative-repetition'),
        narrativeChoices: document.getElementById('gr-narrative-choices'),
        narrativeChapterSummary: document.getElementById('gr-narrative-chapter'),
        npcInitiative: document.getElementById('gr-npc-initiative'),
        worldMovesOn: document.getElementById('gr-world-moves-on'),
        keepsakeOffers: document.getElementById('gr-keepsake-offers'),
        tieReports: document.getElementById('gr-tie-reports')
    };
    const controlKeys = ['protagonistControl', 'controlDialogue', 'controlThought', 'controlBody', 'controlDaily', 'controlRomance', 'controlDecision', 'narrativeLength', 'narrativeDialogue', 'narrativeDensity', 'narrativePace', 'narrativeRepetition', 'narrativeChoices', 'narrativeChapterSummary', 'npcInitiative'];
    const controlFallback = { protagonistControl: 'legacy', npcInitiative: 'off' };
    let controlReady = false;
    function showControl(rules) {
        for (const key of controlKeys) {
            const input = inputs[key];
            if (!input) continue;
            const value = rules?.[key];
            const fallback = controlFallback[key] || 'inherit';
            input.value = typeof value === 'string' && [...input.options].some(option => option.value === value) ? value : fallback;
        }
        if (inputs.worldMovesOn) inputs.worldMovesOn.checked = rules?.worldMovesOn === true;
        if (inputs.keepsakeOffers) inputs.keepsakeOffers.checked = rules?.keepsakeOffers === true;
        if (inputs.tieReports) inputs.tieReports.checked = rules?.tieReports === true;
        controlReady = true;
    }

    let saveTimeout = null;
    const pacingPreset = document.getElementById('gr-pacing-preset');
    const pacingInputs = { foodDemandMultiplier: document.getElementById('gr-food-demand'),
        conflictEnabled: document.getElementById('gr-conflict-enabled'), conflictActiveDays: document.getElementById('gr-conflict-active'),
        conflictRestDays: document.getElementById('gr-conflict-rest'), relationshipPace: document.getElementById('gr-relationship-pace') };
    let pacingPresets = {};
    let hasEconomyOverrides = false;
    function readPacing() {
        return Object.fromEntries(Object.entries(pacingInputs).map(([key, input]) => [key,
            input.type === 'checkbox' ? input.checked : input.tagName === 'SELECT' ? input.value : Number(input.value)]));
    }
    function showPacing(value) {
        for (const [key, input] of Object.entries(pacingInputs)) if (value?.[key] !== undefined) {
            if (input.type === 'checkbox') input.checked = value[key]; else input.value = value[key];
        }
    }
    function matchPacing() {
        const value = readPacing();
        pacingPreset.value = !hasEconomyOverrides && Object.keys(pacingPresets).find(id => {
            const p = pacingPresets[id];
            return p.economyProfile === inputs.economyProfile.value && Object.keys(value).every(k => value[k] === p.worldPacing[k]);
        }) || 'custom';
    }
    pacingPreset.addEventListener('change', () => {
        const p = pacingPresets[pacingPreset.value]; if (!p) return;
        inputs.economyProfile.value = p.economyProfile; showPacing(p.worldPacing); triggerSave();
    });
    Object.values(pacingInputs).forEach(input => input.addEventListener('change', () => { matchPacing(); triggerSave(); }));
    inputs.economyProfile.addEventListener('change', matchPacing);

    function openPanel() {
        rulesPanel.classList.remove('hidden');
        rulesPanel.setAttribute('aria-hidden', 'false');
        rulesBackdrop.classList.remove('hidden');
    }

    function closePanel() {
        rulesPanel.classList.add('hidden');
        rulesPanel.setAttribute('aria-hidden', 'true');
        rulesBackdrop.classList.add('hidden');
    }

    if (rulesBtn) rulesBtn.addEventListener('click', openPanel);
    if (rulesClose) rulesClose.addEventListener('click', closePanel);
    if (rulesBackdrop) rulesBackdrop.addEventListener('click', closePanel);

    function notifySave() {
        if (saveTimeout) clearTimeout(saveTimeout);
        rulesSavedToast.classList.remove('hidden');
        saveTimeout = setTimeout(() => {
            rulesSavedToast.classList.add('hidden');
        }, 2000);
    }

    function triggerSave() {
        const rules = {
            worldPacing: readPacing(),
            enableRpgMechanics: inputs.enableRpgMechanics.checked,
            enableStoryCombat: inputs.enableStoryCombat ? inputs.enableStoryCombat.checked : false,
            defaultMaxHp: parseInt(inputs.defaultMaxHp.value, 10) || 100,
            defaultMaxMp: parseInt(inputs.defaultMaxMp.value, 10) || 50,
            diceDifficulty: inputs.diceDifficulty.value || 'Normal',
            skillCommentary: inputs.skillCommentary.checked,
            backgroundSimulation: inputs.backgroundSimulation.checked,
            autoLorebookGrowth: inputs.autoLorebookGrowth.checked,
            enableNpcRegistry: inputs.enableNpcRegistry ? inputs.enableNpcRegistry.checked : false,
            enableWorldForge: inputs.enableWorldForge ? inputs.enableWorldForge.checked : false,
            enableEmergentSimulation: inputs.enableEmergentSimulation ? inputs.enableEmergentSimulation.checked : false,
            enableFactionReputation: inputs.enableFactionReputation ? inputs.enableFactionReputation.checked : false,
            enableCampaignKit: inputs.enableCampaignKit ? inputs.enableCampaignKit.checked : false,
            campaignKitId: inputs.campaignKitId ? inputs.campaignKitId.value : '',
            enableWorldObservatory: inputs.enableWorldObservatory ? inputs.enableWorldObservatory.checked : false,
            enableCommerce: inputs.enableCommerce ? inputs.enableCommerce.checked : false,
            enableCommerceUi: inputs.enableCommerceUi ? inputs.enableCommerceUi.checked : false,
            economyProfile: inputs.economyProfile ? inputs.economyProfile.value : 'normal',
            playerRole: inputs.playerRole ? inputs.playerRole.value : 'merchant',
            enableNpcAgency: inputs.enableNpcAgency ? inputs.enableNpcAgency.checked : false,
            enableDomainMode: inputs.enableDomainMode ? inputs.enableDomainMode.checked : false,
            enableDomainAudience: inputs.enableDomainAudience ? inputs.enableDomainAudience.checked : false,
            enableDomainRivals: inputs.enableDomainRivals ? inputs.enableDomainRivals.checked : false,
            enableDomainMissions: inputs.enableDomainMissions ? inputs.enableDomainMissions.checked : false,
            enableMassBattle: inputs.enableMassBattle ? inputs.enableMassBattle.checked : false,
            enableGuildMode: inputs.enableGuildMode ? inputs.enableGuildMode.checked : false,
            enableGuildRequests: inputs.enableGuildRequests ? inputs.enableGuildRequests.checked : false,
            enableGuildParties: inputs.enableGuildParties ? inputs.enableGuildParties.checked : false,
            enableNpcRelationships: inputs.enableNpcRelationships ? inputs.enableNpcRelationships.checked : false,
            enableTravelEncounters: inputs.enableTravelEncounters ? inputs.enableTravelEncounters.checked : false,
            travelEncounterDensity: inputs.travelEncounterDensity ? inputs.travelEncounterDensity.value : 'medium',
            simIntervalTurns: inputs.simIntervalTurns ? (parseInt(inputs.simIntervalTurns.value, 10) || 5) : 5
        };
        if (controlReady) {
            for (const key of controlKeys) if (inputs[key] && inputs[key].value) rules[key] = inputs[key].value;
            if (inputs.worldMovesOn) rules.worldMovesOn = inputs.worldMovesOn.checked;
            if (inputs.keepsakeOffers) rules.keepsakeOffers = inputs.keepsakeOffers.checked;
            if (inputs.tieReports) rules.tieReports = inputs.tieReports.checked;
        }
        vscode.postMessage({ type: 'updateGameRules', rules });
        notifySave();
    }

    // Bind change events
    Object.values(inputs).forEach(input => {
        if (!input) return;
        if (input.type === 'checkbox') {
            input.addEventListener('change', triggerSave);
        } else {
            input.addEventListener('change', triggerSave);
            // Auto save on blur for number/text inputs
            input.addEventListener('blur', triggerSave);
        }
    });

    window.addEventListener('message', event => {
        const message = event.data;
        if (message.type === 'gameRules' && message.rules) {
            const rules = message.rules;
            pacingPresets = message.pacingPresets || pacingPresets;
            pacingPreset.disabled = Object.keys(pacingPresets).length === 0;
            showPacing(rules.worldPacing);
            hasEconomyOverrides = [rules.economyResourceProfiles, rules.economyCommodityProfiles, rules.economyResourceModifiers].some(v => v && Object.keys(v).length > 0);
            if (rules.enableRpgMechanics !== undefined) inputs.enableRpgMechanics.checked = rules.enableRpgMechanics;
            if (rules.enableStoryCombat !== undefined && inputs.enableStoryCombat) inputs.enableStoryCombat.checked = rules.enableStoryCombat;
            if (rules.defaultMaxHp !== undefined) inputs.defaultMaxHp.value = rules.defaultMaxHp;
            if (rules.defaultMaxMp !== undefined) inputs.defaultMaxMp.value = rules.defaultMaxMp;
            if (rules.diceDifficulty !== undefined) inputs.diceDifficulty.value = rules.diceDifficulty;
            if (rules.skillCommentary !== undefined) inputs.skillCommentary.checked = rules.skillCommentary;
            if (rules.backgroundSimulation !== undefined) inputs.backgroundSimulation.checked = rules.backgroundSimulation;
            if (rules.autoLorebookGrowth !== undefined) inputs.autoLorebookGrowth.checked = rules.autoLorebookGrowth;
            if (rules.enableNpcRegistry !== undefined && inputs.enableNpcRegistry) inputs.enableNpcRegistry.checked = rules.enableNpcRegistry;
            if (rules.enableWorldForge !== undefined && inputs.enableWorldForge) inputs.enableWorldForge.checked = rules.enableWorldForge;
            if (rules.enableEmergentSimulation !== undefined && inputs.enableEmergentSimulation) inputs.enableEmergentSimulation.checked = rules.enableEmergentSimulation;
            if (rules.enableFactionReputation !== undefined && inputs.enableFactionReputation) inputs.enableFactionReputation.checked = rules.enableFactionReputation;
            if (rules.enableCampaignKit !== undefined && inputs.enableCampaignKit) inputs.enableCampaignKit.checked = rules.enableCampaignKit;
            if (rules.campaignKitId !== undefined && inputs.campaignKitId) inputs.campaignKitId.value = rules.campaignKitId || '';
            if (rules.enableWorldObservatory !== undefined && inputs.enableWorldObservatory) inputs.enableWorldObservatory.checked = rules.enableWorldObservatory;
            if (rules.enableCommerce !== undefined && inputs.enableCommerce) inputs.enableCommerce.checked = rules.enableCommerce;
            if (rules.enableCommerceUi !== undefined && inputs.enableCommerceUi) inputs.enableCommerceUi.checked = rules.enableCommerceUi;
            if (rules.economyProfile !== undefined && inputs.economyProfile) inputs.economyProfile.value = rules.economyProfile;
            matchPacing();
            if (rules.playerRole !== undefined && inputs.playerRole) inputs.playerRole.value = rules.playerRole;
            if (rules.enableNpcAgency !== undefined && inputs.enableNpcAgency) inputs.enableNpcAgency.checked = rules.enableNpcAgency;
            if (rules.enableDomainMode !== undefined && inputs.enableDomainMode) inputs.enableDomainMode.checked = rules.enableDomainMode;
            if (rules.enableDomainAudience !== undefined && inputs.enableDomainAudience) inputs.enableDomainAudience.checked = rules.enableDomainAudience;
            if (rules.enableDomainRivals !== undefined && inputs.enableDomainRivals) inputs.enableDomainRivals.checked = rules.enableDomainRivals;
            if (rules.enableDomainMissions !== undefined && inputs.enableDomainMissions) inputs.enableDomainMissions.checked = rules.enableDomainMissions;
            if (rules.enableMassBattle !== undefined && inputs.enableMassBattle) inputs.enableMassBattle.checked = rules.enableMassBattle;
            if (rules.enableGuildMode !== undefined && inputs.enableGuildMode) inputs.enableGuildMode.checked = rules.enableGuildMode;
            if (rules.enableGuildRequests !== undefined && inputs.enableGuildRequests) inputs.enableGuildRequests.checked = rules.enableGuildRequests;
            if (rules.enableGuildParties !== undefined && inputs.enableGuildParties) inputs.enableGuildParties.checked = rules.enableGuildParties;
            if (rules.enableNpcRelationships !== undefined && inputs.enableNpcRelationships) inputs.enableNpcRelationships.checked = rules.enableNpcRelationships;
            if (rules.enableTravelEncounters !== undefined && inputs.enableTravelEncounters) inputs.enableTravelEncounters.checked = rules.enableTravelEncounters;
            if (rules.travelEncounterDensity !== undefined && inputs.travelEncounterDensity) inputs.travelEncounterDensity.value = rules.travelEncounterDensity;
            if (rules.simIntervalTurns !== undefined && inputs.simIntervalTurns) inputs.simIntervalTurns.value = rules.simIntervalTurns;
            showControl(rules);

            if (message.eventCatalog) {
                renderEventCatalog(message.eventCatalog, rules.excludedEventIds || []);
            }
        }
    });

    let catalogRendered = false;
    
    function renderEventCatalog(catalog, excludedEventIds) {
        const excludedSet = new Set(excludedEventIds);

        if (catalogRendered) {
            catalog.forEach(entry => {
                const cbId = 'gr-ev-' + entry.namespacedId.replace(':', '-');
                const cb = document.getElementById(cbId);
                if (cb) {
                    cb.checked = !excludedSet.has(entry.namespacedId);
                }
            });
            updateCounts(catalog, excludedSet);
            return;
        }
        
        const domainList = document.getElementById('gr-domain-events-list');
        const guildList = document.getElementById('gr-guild-events-list');
        const audienceList = document.getElementById('gr-audience-events-list');
        
        if (!domainList || !guildList || !audienceList) return;
        
        domainList.innerHTML = '';
        guildList.innerHTML = '';
        audienceList.innerHTML = '';
        
        catalog.forEach(entry => {
            const isExcluded = excludedSet.has(entry.namespacedId);
            const isChecked = !isExcluded;
            const cbId = 'gr-ev-' + entry.namespacedId.replace(':', '-');
            
            const row = document.createElement('div');
            row.className = 'img-gen-row';
            row.style.alignItems = 'center';
            row.style.marginBottom = '0.25rem';
            
            const label = document.createElement('label');
            label.htmlFor = cbId;
            label.textContent = entry.label;
            label.setAttribute('data-i18n', 'webview.events.' + entry.label);
            label.title = 'Enabled in this world';
            
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.id = cbId;
            cb.checked = isChecked;
            cb.addEventListener('change', (e) => {
                vscode.postMessage({
                    type: 'excludeEvent',
                    id: entry.namespacedId,
                    excluded: !e.target.checked
                });
                
                if (e.target.checked) {
                    excludedSet.delete(entry.namespacedId);
                } else {
                    excludedSet.add(entry.namespacedId);
                }
                updateCounts(catalog, excludedSet);
                notifySave();
            });
            
            row.appendChild(label);
            row.appendChild(cb);
            
            if (entry.kind === 'domain') domainList.appendChild(row);
            else if (entry.kind === 'guild') guildList.appendChild(row);
            else if (entry.kind === 'audience') audienceList.appendChild(row);
        });
        
        updateCounts(catalog, excludedSet);
        if (window.i18nApplyToElement) {
            window.i18nApplyToElement(domainList);
            window.i18nApplyToElement(guildList);
            window.i18nApplyToElement(audienceList);
        }
        catalogRendered = true;
    }
    
    function updateCounts(catalog, excludedSet) {
        let domainCount = 0, guildCount = 0, audienceCount = 0;
        catalog.forEach(entry => {
            if (!excludedSet.has(entry.namespacedId)) {
                if (entry.kind === 'domain') domainCount++;
                else if (entry.kind === 'guild') guildCount++;
                else if (entry.kind === 'audience') audienceCount++;
            }
        });
        const dCountEl = document.getElementById('gr-domain-count');
        const gCountEl = document.getElementById('gr-guild-count');
        const aCountEl = document.getElementById('gr-audience-count');
        if (dCountEl) dCountEl.textContent = domainCount;
        if (gCountEl) gCountEl.textContent = guildCount;
        if (aCountEl) aCountEl.textContent = audienceCount;
    }

    // Request initial rules
    vscode.postMessage({ type: 'getGameRules' });

})();
