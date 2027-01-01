/** Fills in the battlefield page's template. Pure. */
export interface FieldPageParts {
    title: string;
    styleUri: string;
    scriptUri: string;
    partyUri: string;
    coreUri: string;
    cspSource: string;
    nonce: string;
}

export function renderFieldPage(template: string, parts: FieldPageParts): string {
    return template.replace(/\{\{(\w+)\}\}/g, (whole, key: string) =>
        Object.prototype.hasOwnProperty.call(parts, key) ? parts[key as keyof FieldPageParts] : whole);
}
