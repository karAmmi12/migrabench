declare global {
  interface Window {
    data?: {
      dossier?: {
        number: string;
        applicant: string;
        subject: string;
        status: { label: string };
        filedOn?: string;
      };
    };
  }
}

export {};
