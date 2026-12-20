/**
 * FR-COMMENT-008: a mention is stored in a comment's text as "<@id>" and only counts when the
 * server lists it. While written, the field shows "@Name"; the names chosen from the
 * suggestions turn into IDs when sent.
 */
export interface Person {
  readonly id: string;
  readonly displayName: string;
}

const TOKEN = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/gi;

export type Part = { readonly text: string } | { readonly person: Person } | { readonly someone: true };

/** A comment's text in pieces: plain text, mentions of people the viewer sees, and others. */
export function bodyParts(body: string, mentions: readonly Person[]): Part[] {
  const known = new Map(mentions.map((m) => [m.id.toLowerCase(), m]));
  const parts: Part[] = [];
  let at = 0;
  for (const match of body.matchAll(TOKEN)) {
    if (match.index > at) parts.push({ text: body.slice(at, match.index) });
    const person = known.get((match[1] ?? '').toLowerCase());
    parts.push(person ? { person } : { someone: true });
    at = match.index + match[0].length;
  }
  if (at < body.length) parts.push({ text: body.slice(at) });
  return parts;
}

/** The chosen names, written as "@Name", become "<@id>"; longer names first, so "Ann" never eats "Anna". */
export function encodeMentions(text: string, chosen: readonly Person[]): string {
  let out = text;
  for (const person of [...chosen].sort((a, b) => b.displayName.length - a.displayName.length)) {
    out = out.split(`@${person.displayName}`).join(`<@${person.id}>`);
  }
  return out;
}

/** A comment's text for editing: its mentions as "@Name", and those people as chosen. */
export function decodeMentions(body: string, mentions: readonly Person[]): { text: string; chosen: Person[] } {
  const known = new Map(mentions.map((m) => [m.id.toLowerCase(), m]));
  const chosen = new Map<string, Person>();
  const text = body.replace(TOKEN, (token, id: string) => {
    const person = known.get(id.toLowerCase());
    if (!person) return token;
    chosen.set(person.id, person);
    return `@${person.displayName}`;
  });
  return { text, chosen: [...chosen.values()] };
}

/** The "@…" being typed just before the caret, if any: where it starts and what follows the @. */
export function mentionQuery(before: string): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@<>]{0,30})$/u.exec(before);
  if (!match) return null;
  return { start: match.index + (match[1] ?? '').length, query: match[2] ?? '' };
}

/** FR-COMMENT-008: the people offered for what was typed: a name or one of its words starts so. */
export function suggest(people: readonly Person[], query: string, max = 5): Person[] {
  const wanted = query.toLocaleLowerCase();
  return people.filter((p) => p.displayName.toLocaleLowerCase().split(/\s+/u).some((word) => word.startsWith(wanted)) || p.displayName.toLocaleLowerCase().startsWith(wanted)).slice(0, max);
}
