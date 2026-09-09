import { nanoid } from 'nanoid';

/** Generate a new unique id for domain entities (resources, projects, rows...). */
export const newId = (): string => nanoid();
