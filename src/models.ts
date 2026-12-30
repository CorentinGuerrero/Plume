export interface Note {
  id: string;
  body: string;
  rev: string;
  date: number;
}
export interface Draft {
  body: string;
  id?: string;
  rev?: string;
  folder?: string;
  localOnly?: boolean;
}
export interface Trashed {
  name: string;
  id: string;
  body: string;
  date: number;
  localOnly: boolean;
  favorite: boolean;
  known: boolean;
}
export interface Organize {
  action: "create" | "rename" | "delete" | "move" | "privacy" | "favorite";
  source?: string;
  target?: string;
  rev?: string;
  localOnly?: boolean;
}
export interface Repository {
  name: string;
  id: number;
}
export interface RepoChoice {
  login: string;
  name: string;
  id?: number;
  create?: boolean;
}
export interface Profile {
  base: Record<string, string>;
  objects?: Record<string, { oid: string; rev: string }>;
  url?: string;
  branch?: string;
  last?: number;
  ghRepo?: Repository;
  localOnly?: string[];
}
