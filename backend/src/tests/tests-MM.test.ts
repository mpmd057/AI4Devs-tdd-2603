/**
 * Tests iniciales para la inserción de candidatos.
 *
 * Cubre las dos familias principales descritas en el prompt:
 *   1. Recepción y validación de los datos del formulario  (validator).
 *   2. Guardado del candidato y entidades relacionadas en
 *      la base de datos                                    (candidateService + Prisma).
 *
 * Buenas prácticas aplicadas (ver `buenas-practicas.md`):
 *   - Nombres descriptivos en estilo BDD (describe + it).
 *   - Patrón Arrange / Act / Assert.
 *   - Parametrización con `test.each` para evitar duplicación.
 *   - Mock en las fronteras (Prisma) — la lógica de negocio se ejecuta de verdad.
 */

// ---------------------------------------------------------------------------
// 1) Mock de Prisma en la frontera arquitectónica.
//
//    El factory está auto-contenido para evitar problemas de TDZ derivados
//    del hoisting que jest aplica a `jest.mock`. Recuperamos la instancia
//    compartida después de los imports llamando a `new PrismaClient()`.
// ---------------------------------------------------------------------------
jest.mock('@prisma/client', () => {
    const prismaMock = {
        candidate: {
            create: jest.fn(),
            update: jest.fn(),
            findUnique: jest.fn(),
        },
        education: {
            create: jest.fn(),
            update: jest.fn(),
        },
        workExperience: {
            create: jest.fn(),
            update: jest.fn(),
        },
        resume: {
            create: jest.fn(),
        },
    };

    // Ojo: `target: es5` rompe `instanceof` al extender Error porque `super()`
    // sobreescribe `this`. Restauramos el prototype manualmente para que
    // `error instanceof Prisma.PrismaClientInitializationError` funcione tanto
    // en el código de producción como en el test.
    class PrismaClientInitializationError extends Error {
        constructor(message?: string) {
            super(message);
            this.name = 'PrismaClientInitializationError';
            Object.setPrototypeOf(this, PrismaClientInitializationError.prototype);
        }
    }

    return {
        PrismaClient: jest.fn(() => prismaMock),
        Prisma: { PrismaClientInitializationError },
    };
});

import { PrismaClient, Prisma } from '@prisma/client';
import { addCandidate } from '../application/services/candidateService';
import { validateCandidateData } from '../application/validator';

// Todos los `new PrismaClient()` (test y modelos de dominio) devuelven la
// misma instancia mock gracias al closure del factory.
const prismaMock: any = new (PrismaClient as any)();

// ---------------------------------------------------------------------------
// Helpers de test
// ---------------------------------------------------------------------------
const buildValidCandidate = () => ({
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.com',
    phone: '612345678',
    address: 'Baker Street 221B',
    educations: [
        {
            institution: 'University of Cambridge',
            title: 'Mathematics',
            startDate: '2020-01-01',
            endDate: '2024-01-01',
        },
    ],
    workExperiences: [
        {
            company: 'Analytical Engine Co.',
            position: 'Programmer',
            description: 'First computer programmer',
            startDate: '2024-01-02',
        },
    ],
    cv: {
        filePath: '/uploads/ada-cv.pdf',
        fileType: 'application/pdf',
    },
});

beforeEach(() => {
    jest.clearAllMocks();
});

// ===========================================================================
// Familia 1 — Recepción y validación de los datos del formulario
// ===========================================================================
describe('validateCandidateData (recepción del formulario)', () => {
    describe('camino feliz', () => {
        it('no lanza error cuando el payload es válido', () => {
            // Arrange
            const data = buildValidCandidate();

            // Act + Assert
            expect(() => validateCandidateData(data)).not.toThrow();
        });

        it('omite la validación cuando se está editando un candidato (id presente)', () => {
            // Arrange — payload deliberadamente "vacío" pero con id existente
            const data: any = { id: 42, firstName: '', lastName: '' };

            // Act + Assert
            expect(() => validateCandidateData(data)).not.toThrow();
        });

        it('acepta candidatos sin teléfono porque es opcional', () => {
            // Arrange
            const data = buildValidCandidate() as any;
            delete data.phone;

            // Act + Assert
            expect(() => validateCandidateData(data)).not.toThrow();
        });

        it('acepta candidatos sin educaciones, experiencias ni CV', () => {
            // Arrange
            const data: any = {
                firstName: 'Grace',
                lastName: 'Hopper',
                email: 'grace@example.com',
            };

            // Act + Assert
            expect(() => validateCandidateData(data)).not.toThrow();
        });
    });

    describe('validación de nombres (firstName / lastName)', () => {
        test.each([
            ['', 'cadena vacía'],
            ['A', 'menos de 2 caracteres'],
            ['A'.repeat(101), 'más de 100 caracteres'],
            ['Ada1', 'contiene dígitos'],
            ['Ada_Lovelace', 'contiene guion bajo'],
            ['Ada@Lovelace', 'contiene caracteres especiales'],
        ])('lanza "Invalid name" cuando firstName es %p (%s)', (badName, _label) => {
            const data = { ...buildValidCandidate(), firstName: badName };

            expect(() => validateCandidateData(data)).toThrow('Invalid name');
        });

        it('acepta nombres con tildes y eñes (caracteres latinos)', () => {
            const data = { ...buildValidCandidate(), firstName: 'José', lastName: 'Núñez' };

            expect(() => validateCandidateData(data)).not.toThrow();
        });
    });

    describe('validación de email', () => {
        test.each([
            ['plainaddress', 'sin arroba'],
            ['ada@', 'sin dominio'],
            ['ada@example', 'sin TLD'],
            ['ada@example.c', 'TLD demasiado corto'],
            ['', 'cadena vacía'],
        ])('lanza "Invalid email" cuando email es %p (%s)', (badEmail, _label) => {
            const data = { ...buildValidCandidate(), email: badEmail };

            expect(() => validateCandidateData(data)).toThrow('Invalid email');
        });
    });

    describe('validación de teléfono (formato español)', () => {
        test.each([
            ['123456789', 'no empieza por 6/7/9'],
            ['612', 'demasiado corto'],
            ['61234567890', 'demasiado largo'],
            ['abcdefghi', 'contiene letras'],
        ])('lanza "Invalid phone" cuando phone es %p (%s)', (badPhone, _label) => {
            const data = { ...buildValidCandidate(), phone: badPhone };

            expect(() => validateCandidateData(data)).toThrow('Invalid phone');
        });

        test.each(['612345678', '712345678', '912345678'])(
            'acepta teléfonos españoles válidos: %s',
            (phone) => {
                const data = { ...buildValidCandidate(), phone };

                expect(() => validateCandidateData(data)).not.toThrow();
            },
        );
    });

    describe('validación de dirección', () => {
        it('rechaza direcciones con más de 100 caracteres', () => {
            const data = { ...buildValidCandidate(), address: 'a'.repeat(101) };

            expect(() => validateCandidateData(data)).toThrow('Invalid address');
        });
    });

    describe('validación de educations', () => {
        it('lanza "Invalid date" cuando startDate no tiene formato YYYY-MM-DD', () => {
            const data = buildValidCandidate();
            data.educations[0].startDate = '01/01/2020';

            expect(() => validateCandidateData(data)).toThrow('Invalid date');
        });

        it('lanza "Invalid institution" cuando falta la institución', () => {
            const data = buildValidCandidate();
            (data.educations[0] as any).institution = '';

            expect(() => validateCandidateData(data)).toThrow('Invalid institution');
        });

        it('lanza "Invalid title" cuando el título supera 100 caracteres', () => {
            const data = buildValidCandidate();
            data.educations[0].title = 't'.repeat(101);

            expect(() => validateCandidateData(data)).toThrow('Invalid title');
        });
    });

    describe('validación de workExperiences', () => {
        it('lanza "Invalid company" cuando la empresa está vacía', () => {
            const data = buildValidCandidate();
            (data.workExperiences[0] as any).company = '';

            expect(() => validateCandidateData(data)).toThrow('Invalid company');
        });

        it('lanza "Invalid position" cuando el puesto está vacío', () => {
            const data = buildValidCandidate();
            (data.workExperiences[0] as any).position = '';

            expect(() => validateCandidateData(data)).toThrow('Invalid position');
        });

        it('lanza "Invalid description" cuando la descripción supera 200 caracteres', () => {
            const data = buildValidCandidate();
            data.workExperiences[0].description = 'x'.repeat(201);

            expect(() => validateCandidateData(data)).toThrow('Invalid description');
        });
    });

    describe('validación de CV', () => {
        test.each([
            [{ filePath: '/cv.pdf' }, 'falta fileType'],
            [{ fileType: 'application/pdf' }, 'falta filePath'],
            [{ filePath: 123, fileType: 'application/pdf' }, 'filePath no es string'],
            [{ filePath: '/cv.pdf', fileType: 99 }, 'fileType no es string'],
        ])('lanza "Invalid CV data" para %p (%s)', (cv, _label) => {
            const data = { ...buildValidCandidate(), cv };

            expect(() => validateCandidateData(data)).toThrow('Invalid CV data');
        });

        it('no valida el CV cuando viene como objeto vacío', () => {
            const data = { ...buildValidCandidate(), cv: {} };

            expect(() => validateCandidateData(data)).not.toThrow();
        });
    });
});

// ===========================================================================
// Familia 2 — Guardado en base de datos
// ===========================================================================
describe('addCandidate (guardado en base de datos)', () => {
    it('persiste el candidato y devuelve el registro creado por Prisma', async () => {
        // Arrange
        const data = buildValidCandidate();
        prismaMock.candidate.create.mockResolvedValue({ id: 1, ...data });
        prismaMock.education.create.mockResolvedValue({ id: 10 });
        prismaMock.workExperience.create.mockResolvedValue({ id: 20 });
        prismaMock.resume.create.mockResolvedValue({ id: 30 });

        // Act
        const result = await addCandidate(data);

        // Assert
        expect(prismaMock.candidate.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.candidate.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                firstName: data.firstName,
                lastName: data.lastName,
                email: data.email,
                phone: data.phone,
                address: data.address,
            }),
        });
        expect(result).toMatchObject({ id: 1, email: data.email });
    });

    it('guarda cada Education asociada al candidato recién creado', async () => {
        // Arrange
        const data = buildValidCandidate();
        prismaMock.candidate.create.mockResolvedValue({ id: 7 });
        prismaMock.education.create.mockResolvedValue({ id: 11 });
        prismaMock.workExperience.create.mockResolvedValue({ id: 21 });
        prismaMock.resume.create.mockResolvedValue({ id: 31 });

        // Act
        await addCandidate(data);

        // Assert
        expect(prismaMock.education.create).toHaveBeenCalledTimes(data.educations.length);
        expect(prismaMock.education.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                institution: 'University of Cambridge',
                title: 'Mathematics',
                candidateId: 7,
            }),
        });
    });

    it('guarda cada WorkExperience asociada al candidato', async () => {
        // Arrange
        const data = buildValidCandidate();
        prismaMock.candidate.create.mockResolvedValue({ id: 8 });
        prismaMock.workExperience.create.mockResolvedValue({ id: 22 });
        prismaMock.education.create.mockResolvedValue({ id: 12 });
        prismaMock.resume.create.mockResolvedValue({ id: 32 });

        // Act
        await addCandidate(data);

        // Assert
        expect(prismaMock.workExperience.create).toHaveBeenCalledTimes(
            data.workExperiences.length,
        );
        expect(prismaMock.workExperience.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                company: 'Analytical Engine Co.',
                position: 'Programmer',
                candidateId: 8,
            }),
        });
    });

    it('guarda el CV asociado al candidato', async () => {
        // Arrange
        const data = buildValidCandidate();
        prismaMock.candidate.create.mockResolvedValue({ id: 9 });
        prismaMock.education.create.mockResolvedValue({ id: 13 });
        prismaMock.workExperience.create.mockResolvedValue({ id: 23 });
        prismaMock.resume.create.mockResolvedValue({ id: 33 });

        // Act
        await addCandidate(data);

        // Assert
        expect(prismaMock.resume.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.resume.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                filePath: '/uploads/ada-cv.pdf',
                fileType: 'application/pdf',
                candidateId: 9,
            }),
        });
    });

    it('no llama a education / workExperience / resume cuando no se proporcionan', async () => {
        // Arrange — payload mínimo válido
        const data: any = {
            firstName: 'Grace',
            lastName: 'Hopper',
            email: 'grace@example.com',
        };
        prismaMock.candidate.create.mockResolvedValue({ id: 100 });

        // Act
        await addCandidate(data);

        // Assert
        expect(prismaMock.candidate.create).toHaveBeenCalledTimes(1);
        expect(prismaMock.education.create).not.toHaveBeenCalled();
        expect(prismaMock.workExperience.create).not.toHaveBeenCalled();
        expect(prismaMock.resume.create).not.toHaveBeenCalled();
    });

    it('lanza un error legible cuando el email ya existe en BD (P2002)', async () => {
        // Arrange
        const data = buildValidCandidate();
        const uniqueViolation: any = new Error('Unique constraint failed');
        uniqueViolation.code = 'P2002';
        prismaMock.candidate.create.mockRejectedValue(uniqueViolation);

        // Act + Assert
        await expect(addCandidate(data)).rejects.toThrow(
            'The email already exists in the database',
        );
    });

    it('propaga errores de validación sin tocar la base de datos', async () => {
        // Arrange
        const data = { ...buildValidCandidate(), email: 'not-an-email' };

        // Act + Assert
        await expect(addCandidate(data)).rejects.toThrow(/Invalid email/);
        expect(prismaMock.candidate.create).not.toHaveBeenCalled();
    });

    it('reporta un error claro cuando no se puede conectar a la base de datos', async () => {
        // Arrange
        const data = buildValidCandidate();
        const initError = new (Prisma as any).PrismaClientInitializationError(
            'connect ECONNREFUSED',
        );
        prismaMock.candidate.create.mockRejectedValue(initError);

        // Act + Assert
        await expect(addCandidate(data)).rejects.toThrow(/no se pudo conectar/i);
    });
});
