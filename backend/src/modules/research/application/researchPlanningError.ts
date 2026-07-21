export class ResearchPlanValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResearchPlanValidationError';
  }
}
