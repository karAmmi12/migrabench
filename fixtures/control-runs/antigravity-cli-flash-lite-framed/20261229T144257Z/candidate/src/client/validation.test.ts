import { describe, it, expect } from 'vitest';
import { validateSearch, validateDossier, parseStrictDate } from './validation';

describe('validation', () => {
  it('parses strict dates correctly', () => {
    expect(parseStrictDate('31/01/2026')).not.toBeNull();
    expect(parseStrictDate('31/02/2026')).toBeNull(); // invalid date
    expect(parseStrictDate('invalid')).toBeNull();
  });

  it('validates search criteria (number mask, dates, validwhen)', () => {
    // Valid search
    const errs1 = validateSearch({
      number: 'D-0001',
      filedFrom: '01/01/2026',
      filedTo: '31/01/2026',
    });
    expect(errs1).toHaveLength(0);

    // Invalid number mask
    const errs2 = validateSearch({ number: '1234' });
    expect(errs2).toHaveLength(1);
    expect(errs2[0]).toContain('D-');

    // Invalid date order (filedTo < filedFrom)
    const errs3 = validateSearch({
      filedFrom: '15/01/2026',
      filedTo: '10/01/2026',
    });
    expect(errs3).toHaveLength(1);
    expect(errs3[0]).toContain('postérieure');
  });

  it('validates dossier form (required, maxlength)', () => {
    // Valid dossier
    const errs1 = validateDossier({
      applicant: 'Alice Dupont',
      subject: 'Demande de permis',
    });
    expect(errs1).toHaveLength(0);

    // Missing applicant and subject
    const errs2 = validateDossier({ applicant: '', subject: '' });
    expect(errs2).toHaveLength(2);

    // Applicant too long (> 80 chars)
    const errs3 = validateDossier({
      applicant: 'A'.repeat(81),
      subject: 'Objet valide',
    });
    expect(errs3).toHaveLength(1);
    expect(errs3[0]).toContain('80');
  });
});
