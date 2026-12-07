function buildQuery(params = {}) {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      sp.set(key, String(val));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

async function request(path, options = {}) {
  const init = {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers: {
      ...(options.headers || {}),
      'X-PMS-Requested-With': '1',
    },
  };

  if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
  }

  const res = await fetch(path, init);
  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && data.error) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.payload = data;
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('pms:unauthorized', { detail: { path, status: 401 } }));
    }
    throw err;
  }

  return data;
}

export const api = {
  authStatus() {
    return request('/api/auth/status');
  },

  login(password) {
    return request('/api/auth/login', { method: 'POST', body: { password } });
  },

  logout() {
    return request('/api/auth/logout', { method: 'POST' });
  },

  listBackups() {
    return request('/api/backups');
  },

  createBackup() {
    return request('/api/backups', { method: 'POST' });
  },

  getToday() {
    return request('/api/today');
  },

  listInbox(status) {
    return request(`/api/inbox${buildQuery({ status })}`);
  },

  createInboxItem(body) {
    return request('/api/inbox', { method: 'POST', body });
  },

  updateInboxItem(id, body) {
    return request(`/api/inbox/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  },

  deleteInboxItem(id) {
    return request(`/api/inbox/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  promoteInboxItem(id, body) {
    return request(`/api/inbox/${encodeURIComponent(id)}/promote`, { method: 'POST', body });
  },

  listReviews() {
    return request('/api/reviews');
  },

  getCurrentReview() {
    return request('/api/reviews/current');
  },

  saveReview(body) {
    return request('/api/reviews', { method: 'POST', body });
  },

  getDashboard() {
    return request('/api/dashboard');
  },

  listModules() {
    return request('/api/modules');
  },

  listTemplates() {
    return request('/api/templates');
  },

  saveTemplate(tpl) {
    return request('/api/templates', { method: 'POST', body: tpl });
  },

  listProjects(params = {}) {
    return request(
      `/api/projects${buildQuery({
        lifecycle: params.lifecycle,
        q: params.q,
        domain: params.domain,
      })}`
    );
  },

  getProject(id) {
    return request(`/api/projects/${encodeURIComponent(id)}`);
  },

  createProject(body) {
    return request('/api/projects', { method: 'POST', body });
  },

  updateProject(id, body) {
    return request(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  },

  getProjectContext(id) {
    return request(`/api/projects/${encodeURIComponent(id)}/context`);
  },

  importProject(bundle) {
    return request('/api/projects/import', { method: 'POST', body: bundle });
  },

  listTasks(params = {}) {
    return request(
      `/api/tasks${buildQuery({
        project_id: params.project_id,
        status: params.status,
        priority: params.priority,
        claimed_by: params.claimed_by,
        sprint_id: params.sprint_id,
      })}`
    );
  },

  createTask(body) {
    return request('/api/tasks', { method: 'POST', body });
  },

  updateTask(id, body) {
    return request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  },

  deleteTask(id) {
    return request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  claimTask(id, body) {
    return request(`/api/tasks/${encodeURIComponent(id)}/claim`, { method: 'POST', body });
  },

  listMilestones(projectId) {
    return request(`/api/milestones${buildQuery({ project_id: projectId })}`);
  },

  createMilestone(body) {
    return request('/api/milestones', { method: 'POST', body });
  },

  updateMilestone(id, body) {
    return request(`/api/milestones/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  },

  deleteMilestone(id) {
    return request(`/api/milestones/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  listAgents(projectId) {
    return request(`/api/agents${buildQuery({ project_id: projectId })}`);
  },

  heartbeat(body) {
    return request('/api/agents/heartbeat', { method: 'POST', body });
  },

  listLogs(params = {}) {
    return request(
      `/api/logs${buildQuery({
        project_id: params.project_id,
        kind: params.kind,
        limit: params.limit,
      })}`
    );
  },

  addLog(body) {
    return request('/api/logs', { method: 'POST', body });
  },

  listModuleItems(projectId, moduleId, status) {
    return request(
      `/api/projects/${encodeURIComponent(projectId)}/module-items${buildQuery({
        module_id: moduleId,
        status,
      })}`
    );
  },

  upsertModuleItem(body) {
    return request('/api/module-items', { method: 'POST', body });
  },

  deleteModuleItem(id) {
    return request(`/api/module-items/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  exportUrl(projectId, format = 'markdown') {
    return `/api/projects/${encodeURIComponent(projectId)}/export?format=${encodeURIComponent(format)}`;
  },

  listSprints(projectId, status) {
    return request(
      `/api/sprints${buildQuery({
        project_id: projectId,
        status,
      })}`
    );
  },

  createSprint(body) {
    return request('/api/sprints', { method: 'POST', body });
  },

  updateSprint(id, body) {
    return request(`/api/sprints/${encodeURIComponent(id)}`, { method: 'PATCH', body });
  },

  deleteSprint(id) {
    return request(`/api/sprints/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  startSprint(id) {
    return request(`/api/sprints/${encodeURIComponent(id)}/start`, { method: 'POST' });
  },

  completeSprint(id, body = {}) {
    return request(`/api/sprints/${encodeURIComponent(id)}/complete`, { method: 'POST', body });
  },

  getProjectMetrics(projectId) {
    return request(`/api/projects/${encodeURIComponent(projectId)}/metrics`);
  },

  listSpaces() {
    return request('/api/spaces');
  },

  saveSpace(body) {
    return request('/api/spaces', { method: 'POST', body });
  },

  deleteSpace(id) {
    return request(`/api/spaces/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  saveModule(body) {
    return request('/api/modules', { method: 'POST', body });
  },

  deleteModule(id) {
    return request(`/api/modules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  getSettings() {
    return request('/api/settings');
  },

  saveSettings(body) {
    return request('/api/settings', { method: 'PUT', body });
  },

  exportSetupUrl() {
    return '/api/setup/export';
  },

  importSetup(pack) {
    return request('/api/setup/import', { method: 'POST', body: pack });
  },

  listPlugins() {
    return request('/api/plugins');
  },
};
