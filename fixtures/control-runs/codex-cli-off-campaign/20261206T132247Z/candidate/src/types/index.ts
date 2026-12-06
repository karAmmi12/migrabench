export interface Dossier { numero: string; applicant: string; subject: string; status: Status; filedOn: string; submittedOn?: string | null; }

export enum Status {
    BROUILLON = 'BROUILLON',
    EN_INSTRUCTION = 'EN_INSTRUCTION',
    REMIS = 'REMIS'
}

const STATUS_LABELS: Record<Status, string> = {
    [Status.BROUILLON]: 'Brouillon',
    [Status.EN_INSTRUCTION]: 'En instruction',
    [Status.REMIS]: 'Remis'
};

export function getStatusLabel(status: Status): string {
    return STATUS_LABELS[status];
}

export function isLocked(status: Status): boolean {
    return status === 'BROUILLON' || status === 'EN_INSTRUCTION' || status === 'REMIS';
}
