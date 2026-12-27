// Only join overlapping reads. Never keep a settled result or a user's access decision.
// A task write replaces the database's epoch, so a refresh cannot join a pre-write scan.
export class ProjectReads<T> {
  private readonly pending = new WeakMap<object, Map<string, Promise<T>>>();

  read(epoch: object, project: string, load: () => Promise<T>): Promise<T> {
    let scans = this.pending.get(epoch);
    if (!scans) {
      scans = new Map();
      this.pending.set(epoch, scans);
    }
    const existing = scans.get(project);
    if (existing) return existing;
    const current = scans;
    const request = load().finally(() => current.delete(project));
    current.set(project, request);
    return request;
  }
}
