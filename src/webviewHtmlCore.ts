export interface WebviewHtmlAssets {
    styleUri: string;
    scriptUri: string;
    mermaidUri: string;
    threeUri: string;
    genesisAssetBaseUri: string;
    cspSource: string;
    nonce: string;
    /** Look and open side panel, so the first paint already matches the saved choice. */
    shellLook?: string;
    shellSide?: string;
    /** '1' once the player has been told what the buttons beside the story are. */
    shellGuided?: string;
}

/** Pure production HTML renderer so resource and CSP injection are testable. */
export function renderWebviewHtml(template: string, assets: WebviewHtmlAssets): string {
    const replacements: Array<[string, string]> = [
        ['{{styleUri}}', assets.styleUri],
        ['{{scriptUri}}', assets.scriptUri],
        ['{{mermaidUri}}', assets.mermaidUri],
        ['{{threeUri}}', assets.threeUri],
        ['{{genesisAssetBaseUri}}', assets.genesisAssetBaseUri],
        ['{{cspSource}}', assets.cspSource],
        ['{{nonce}}', assets.nonce],
        ['{{shellLook}}', assets.shellLook ?? 'night'],
        ['{{shellSide}}', assets.shellSide ?? ''],
        ['{{shellGuided}}', assets.shellGuided ?? ''],
    ];
    let html = template;
    for (const [placeholder, value] of replacements) {
        html = html.split(placeholder).join(value);
    }
    return html;
}
