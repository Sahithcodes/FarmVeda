/** Optional REST client for the FarmVeda FastAPI backend. Local Dexie remains the default. */
const baseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\$/, "") as string | undefined;
const TOKEN_KEY = "farmveda_api_access_token";
const REFRESH_KEY = "farmveda_api_refresh_token";

export class ApiError extends Error {
  constructor(message: string, public status: number, public details?: unknown) { super(message); }
}

function authToken() { return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY); }
function refreshToken() { return sessionStorage.getItem(REFRESH_KEY) || localStorage.getItem(REFRESH_KEY); }
function remembered() { return Boolean(localStorage.getItem(REFRESH_KEY)); }

export const apiClient = {
  get configured() { return Boolean(baseUrl); },
  setAccessToken(token: string, refreshToken?: string, remember = false) {
    const store = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    store.setItem(TOKEN_KEY, token);
    other.removeItem(TOKEN_KEY);
    if (refreshToken) store.setItem(REFRESH_KEY, refreshToken);
    other.removeItem(REFRESH_KEY);
  },
  clearAccessToken() { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(REFRESH_KEY); localStorage.removeItem(REFRESH_KEY); },
  async restoreSession() {
    if (!authToken() && !refreshToken()) return undefined;
    try {
      return await this.request<{id:string;full_name:string;email:string;preferred_language?:'en'|'hi'|'kn'}>("/auth/me");
    } catch (error) {
      if (error instanceof ApiError && error.status == 401) {
        this.clearAccessToken();
        return undefined;
      }
      throw error;
    }
  },
  async request<T>(path: string, init: RequestInit = {}, signal?: AbortSignal, retryAfterRefresh = true): Promise<T> {
    if (!baseUrl) throw new ApiError("Backend API is not configured. Set VITE_API_BASE_URL.", 0);
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, { ...init, headers, signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      window.dispatchEvent(new CustomEvent("farmveda:api-error", { detail: "Cannot reach the FarmVeda backend. Check that it is running and try again." }));
      throw new ApiError("Cannot reach the FarmVeda backend. Check that it is running and try again.", 0);
    }
    if (response.status == 401 && retryAfterRefresh) {
      const savedRefreshToken = refreshToken();
      if (savedRefreshToken) {
        try {
          const refreshResponse = await fetch(`${baseUrl}/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ refresh_token: savedRefreshToken }),
            signal,
          });
          if (refreshResponse.ok) {
            const refreshed = await refreshResponse.json() as { access_token: string; refresh_token: string };
            this.setAccessToken(refreshed.access_token, refreshed.refresh_token, remembered());
            return this.request<T>(path, init, signal, false);
          }
          this.clearAccessToken();
        } catch {
          this.clearAccessToken();
        }
      }
    }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const message = typeof body?.detail == "string" ? body.detail
        : response.status == 403 ? "You do not have permission to perform this action."
        : response.status == 422 ? "Some submitted information is invalid. Check the fields and try again."
        : response.status >= 500 ? "The backend encountered an error. Please try again shortly."
        : `The backend request failed (${response.status}).`;
      if (response.status == 401 && !path.includes("/auth/login") && !path.includes("/auth/register")) {
        this.clearAccessToken();
        window.dispatchEvent(new Event("farmveda:unauthorized"));
      }
      window.dispatchEvent(new CustomEvent("farmveda:api-error", { detail: message }));
      throw new ApiError(message, response.status, body);
    }
    if (response.status == 204) return undefined as T;
    return response.json() as Promise<T>;
  },
  async login(email: string, password: string, remember = false, signal?: AbortSignal) {
    const result = await this.request<{access_token:string;refresh_token:string;user:unknown}>("/auth/login", { method:"POST", body:JSON.stringify({email,password}) }, signal);
    this.setAccessToken(result.access_token, result.refresh_token, remember);
    return result;
  },
  async register(input: {full_name:string;email:string;mobile_number?:string;password:string;preferred_language?:string}, signal?: AbortSignal) {
    const result = await this.request<{access_token:string;refresh_token:string;user:unknown}>("/auth/register", { method:"POST", body:JSON.stringify(input) }, signal);
    this.setAccessToken(result.access_token, result.refresh_token, true);
    return result;
  },
  async getMe(signal?: AbortSignal) {
    return this.request<{ id: string; full_name: string; email: string; mobile_number?: string | null; preferred_language?: string }>("/auth/me", {}, signal);
  },
  async updateMe(data: { mobile_number?: string; full_name?: string; preferred_language?: string }, signal?: AbortSignal) {
    return this.request<{ id: string; full_name: string; email: string; mobile_number?: string | null; preferred_language?: string }>("/auth/me", { method: "PATCH", body: JSON.stringify(data) }, signal);
  },
  async logout() {
    try {
      if (authToken()) await this.request("/auth/logout", { method: "POST" });
    } finally {
      this.clearAccessToken();
    }
  },

  // --- Irrigation Recommendation & Schedule Endpoints ---
  // NOTE: baseUrl already includes /api/v1, so paths must NOT repeat it.
  async getFieldIrrigationRecommendation(farmId: string, fieldId: string, signal?: AbortSignal) {
    return this.request<{
      field_id: string;
      field_name: string;
      crop_type: string;
      status: string;
      recommendation: string | null;
      probability: number | null;
      suggested_minutes: number | null;
      current_moisture: number | null;
      safety_override: boolean;
      fallback_method: string | null;
      growth_stage?: string;
      reasons: string[];
      model_version: string | null;
      // Phase 4: Water depth, volume, pump runtime, available-water bar
      water_depth_mm: number | null;
      water_volume_liters: number | null;
      pump_runtime_minutes: number | null;
      wilting_point: number;
      field_capacity: number;
      available_water_pct: number | null;
      recommendation_source?: string | null;
      last_reading_at?: string | null;
      last_reading_age_hours?: number | null;
      data_source?: string | null;
      stale?: boolean;
    }>(`/farms/${farmId}/fields/${fieldId}/irrigation-recommendation`, {}, signal);
  },
  async getIrrigationRecommendation(farmId: string, fieldId: string, signal?: AbortSignal) {
    return this.getFieldIrrigationRecommendation(farmId, fieldId, signal);
  },
  async getFarmIrrigationRecommendations(farmId: string, signal?: AbortSignal) {
    return this.request<{
      farm_id: string;
      farm_name: string;
      has_coordinates: boolean;
      coordinates_hint: string | null;
      fields: Array<{
        field_id: string;
        field_name: string;
        crop_type: string;
        status: string;
        recommendation: string | null;
        probability: number | null;
        suggested_minutes: number | null;
        current_moisture: number | null;
        safety_override: boolean;
        fallback_method: string | null;
        growth_stage?: string;
      }>;
      summary: {
        total_fields: number;
        irrigate_now_count: number;
        no_recent_data_count: number;
        headline: string;
      };
    }>(`/farms/${farmId}/irrigation-recommendations`, {}, signal);
  },
  async getIrrigationSchedule(farmId: string, fieldId: string, signal?: AbortSignal) {
    return this.request<{
      field_id: string;
      generated_at: string;
      recommendation_source: string;
      irrigation_probability: number | null;
      irrigation_required_within_6h: boolean | null;
      predicted_irrigation_minutes: number | null;
      model_version: string | null;
      schedules: Array<{
        start_at: string;
        end_at: string;
        duration_minutes: number;
        reason: string;
        confidence: string;
      }>;
      status: string;
      reason: string;
      warnings: string[];
      fallback_reason: string | null;
      safety_override: boolean;
      water_volume_liters: number | null;
      flow_rate_lph: number | null;
      volume_calculation_note: string | null;
    }>(`/farms/${farmId}/fields/${fieldId}/irrigation-schedule`, {}, signal);
  },
  async optimizeIrrigationSchedule(
    farmId: string,
    fieldId: string,
    constraints?: {
      allowed_windows?: Array<{ start: string; end: string }>;
      max_session_minutes?: number;
      buffer_minutes?: number;
      daily_water_budget_liters?: number;
      max_lookahead_hours?: number;
      prefer_early_windows?: boolean;
    },
    signal?: AbortSignal
  ) {
    return this.request<{
      field_id: string;
      generated_at: string;
      recommendation_source: string;
      irrigation_probability: number | null;
      irrigation_required_within_6h: boolean | null;
      predicted_irrigation_minutes: number | null;
      model_version: string | null;
      schedules: Array<{
        start_at: string;
        end_at: string;
        duration_minutes: number;
        reason: string;
        confidence: string;
        strategy: string;
        water_volume_liters: number | null;
      }>;
      status: string;
      reason: string;
      warnings: string[];
      fallback_reason: string | null;
      safety_override: boolean;
      water_volume_liters: number | null;
      flow_rate_lph: number | null;
      volume_calculation_note: string | null;
      constraints_used: Record<string, unknown> | null;
      candidate_plans: Array<{
        strategy: string;
        score: number;
        total_duration_minutes: number;
        total_water_volume_liters: number | null;
        reason: string;
        slots: Array<{
          start_at: string;
          end_at: string;
          duration_minutes: number;
          reason: string;
          confidence: string;
        }>;
      }>;
      selected_strategy: string | null;
    }>(
      `/farms/${farmId}/fields/${fieldId}/irrigation-schedule/optimize`,
      { method: "POST", body: JSON.stringify({ constraints }) },
      signal
    );
  },
  async getIrrigationStatus(fieldId: string, signal?: AbortSignal) {
    return this.request<{field_id: string; status: string; mode: string | null; last_event: string | null; hardware_control: boolean}>(`/irrigation/${fieldId}/status`, {}, signal);
  },
  async confirmIrrigationSchedule(farmId: string, fieldId: string, scheduleId: string, signal?: AbortSignal) {
    return this.request<{id: string; status: string}>(
      `/farms/${farmId}/fields/${fieldId}/irrigation-schedule/confirm?schedule_id=${encodeURIComponent(scheduleId)}`,
      { method: "POST" },
      signal
    );
  },
  async cancelIrrigationSchedule(farmId: string, fieldId: string, scheduleId: string, signal?: AbortSignal) {
    return this.request<{id: string; status: string}>(
      `/farms/${farmId}/fields/${fieldId}/irrigation-schedule/cancel?schedule_id=${encodeURIComponent(scheduleId)}`,
      { method: "POST" },
      signal
    );
  },
  async completeIrrigationSchedule(
    farmId: string,
    fieldId: string,
    scheduleId: string,
    actualDurationMinutes?: number,
    waterUsageLiters?: number,
    signal?: AbortSignal
  ) {
    return this.request<{
      id: string;
      field_id: string;
      duration_minutes: number;
      water_usage_liters: number | null;
      status: string;
    }>(
      `/farms/${farmId}/fields/${fieldId}/irrigation-schedule/complete?schedule_id=${encodeURIComponent(scheduleId)}&actual_duration_minutes=${actualDurationMinutes ?? ""}&water_usage_liters=${waterUsageLiters ?? ""}`,
      { method: "POST" },
      signal
    );
  },

  async createField(farmId: string, data: {
    field_name: string;
    crop_type: string;
    soil_type: string;
    area: number;
    area_unit?: string;
    planting_date?: Date | string | null;
    irrigation_type?: string;
    flow_rate_lph?: number | null;
  }, signal?: AbortSignal) {
    return this.request<{
      id: string;
      farm_id: string;
      field_name: string;
      crop_type: string;
      soil_type: string;
      area: number;
      area_unit: string;
      planting_date: string | null;
      growth_stage: string | null;
      flow_rate_lph: number | null;
      irrigation_type: string;
      created_at: string;
    }>(`/farms/${encodeURIComponent(farmId)}/fields`, { method: "POST", body: JSON.stringify(data) }, signal);
  },
  async listIrrigationSchedules(farmId: string, fieldId: string, signal?: AbortSignal) {
    return this.request<Array<{
      id: string;
      field_id: string;
      mode: string;
      start_at: string;
      duration_minutes: number;
      status: string;
    }>>(`/farms/${farmId}/fields/${fieldId}/irrigation-schedules`, {}, signal);
  },

  // --- Suggested Irrigation Method (rule-based) ---
  async suggestIrrigationMethod(data: {
    crop_type: string;
    growth_stage?: string | null;
    soil_type: string;
    area_acres?: number | null;
    water_availability?: string | null;
    terrain?: string | null;
  }, signal?: AbortSignal) {
    return this.request<{
      suggested_method: string;
      confidence: string;
      reasons: string[];
      limitations: string[];
      rule_based: boolean;
    }>("/irrigation/suggest-method", { method: "POST", body: JSON.stringify(data) }, signal);
  },
  async getIrrigationHistory(fieldId: string, signal?: AbortSignal) {
    return this.request<Array<{
      id: string;
      field_id: string;
      mode: string;
      start_at: string;
      end_at: string | null;
      duration_minutes: number | null;
      water_usage_liters: number | null;
      status: string;
      source: string;
    }>>(`/irrigation/${fieldId}/history`, {}, signal);
  },

  // --- ML Model Management Endpoints ---
  async listMlModels(signal?: AbortSignal) {
    return this.request<Array<{
      name: string;
      path: string;
      type: string;
      model_version: string | null;
      feature_names: string[] | null;
      trained_at: string | null;
      size_bytes: number | null;
    }>>("/api/v1/ml/models", {}, signal);
  },
  async mlComparison(signal?: AbortSignal) {
    return this.request<{
      status: string;
      models: Array<{ name: string; validation_mae: number | null; status: string }>;
      best_model: string | null;
      config: Record<string, unknown> | null;
    }>("/api/v1/ml/comparison", {}, signal);
  },
  async mlPredict(fieldId: string, signal?: AbortSignal) {
    return this.request<{
      field_id: string;
      generated_at: string;
      model_version: string | null;
      recommendation_source: string;
      fallback_reason: string | null;
      safety_override: boolean;
      irrigation_probability: number | null;
      irrigation_required_within_6h: boolean | null;
      predicted_irrigation_minutes: number | null;
      feature_data_quality: Record<string, unknown> | null;
      feature_order: string[] | null;
      unavailable_features: Array<Record<string, string>> | null;
      warnings: string[] | null;
    }>("/api/v1/ml/predict", { method: "POST", body: JSON.stringify({ field_id: fieldId }) }, signal);
  },
  async trainMlModels(signal?: AbortSignal) {
    return this.request<{
      trained_models: Array<{ name: string; validation_mae: number | null; status: string; error: string | null }>;
      best_model: string | null;
      saved_artifact: string | null;
      config: Record<string, unknown> | null;
    }>("/api/v1/ml/train", { method: "POST" }, signal);
  },

  // --- MLflow Model Versioning & Performance Tracking ---
  async listMlflowExperiments(signal?: AbortSignal) {
    return this.request<Array<{
      experiment_id: string;
      name: string;
      lifecycle_stage: string;
      artifact_location: string | null;
      creation_time: string | null;
      last_update_time: string | null;
      run_count: number;
      latest_run: {
        run_id: string;
        run_name: string | null;
        status: string | null;
        start_time: string | null;
      } | null;
    }>>("/api/v1/mlflow/experiments", {}, signal);
  },
  async listMlflowRuns(experimentId: string, maxResults = 100, signal?: AbortSignal) {
    return this.request<Array<{
      run_id: string;
      experiment_id: string;
      run_name: string | null;
      status: string | null;
      start_time: string | null;
      end_time: string | null;
      artifact_uri: string | null;
      lifecycle_stage: string | null;
      metrics: Record<string, number>;
      params: Record<string, string>;
      tags: Record<string, string>;
      cls_pr_auc: number | null;
      cls_f1: number | null;
      reg_mae: number | null;
    }>>(`/api/v1/mlflow/experiments/${encodeURIComponent(experimentId)}/runs?max_results=${maxResults}`, {}, signal);
  },
  async getMlflowRun(runId: string, signal?: AbortSignal) {
    return this.request<{
      run_id: string;
      experiment_id: string;
      run_name: string | null;
      status: string | null;
      start_time: string | null;
      end_time: string | null;
      artifact_uri: string | null;
      lifecycle_stage: string | null;
      metrics: Record<string, number>;
      params: Record<string, string>;
      tags: Record<string, string>;
      artifacts: Array<{ key: string; is_dir: boolean; file_size: number | null }>;
    }>(`/api/v1/mlflow/runs/${encodeURIComponent(runId)}`, {}, signal);
  },
  async listMlflowModelVersions(signal?: AbortSignal) {
    return this.request<Array<{
      name: string;
      version: string;
      stage: string;
      run_id: string;
      creation_time: string | null;
      last_updated: string | null;
      description: string | null;
      source: string | null;
    }>>("/api/v1/mlflow/model-versions", {}, signal);
  },
  async compareMlflowRuns(runIds: string[], signal?: AbortSignal) {
    return this.request<Array<{
      run_id: string;
      run_name: string | null;
      start_time: string | null;
      model_version: string | null;
      metrics: Record<string, number>;
      params: Record<string, string>;
    }>>(`/api/v1/mlflow/compare-runs?run_ids=${encodeURIComponent(runIds.join(","))}`, {}, signal);
  },

  // --- Notifications: multi-channel alert delivery (web push, sms, email) ---
  async getVapidPublicKey(signal?: AbortSignal) {
    return this.request<{ public_key: string }>("/api/v1/notifications/vapid-public-key", {}, signal);
  },
  async getUnreadNotificationCount(signal?: AbortSignal) {
    return this.request<{ unread_count: number }>("/api/v1/notifications/unread-count", {}, signal);
  },
  async markNotificationRead(notificationId: string, signal?: AbortSignal) {
    return this.request<{ id: string; read: boolean }>(`/api/v1/notifications/${encodeURIComponent(notificationId)}/read`, { method: "PATCH" }, signal);
  },
  async markNotificationResolved(notificationId: string, signal?: AbortSignal) {
    return this.request<{ id: string; resolved: boolean }>(`/api/v1/notifications/${encodeURIComponent(notificationId)}/resolve`, { method: "PATCH" }, signal);
  },
  async subscribePush(data: { endpoint: string; p256dh: string; auth: string }, signal?: AbortSignal) {
    return this.request<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string; created_at: string }>("/api/v1/notifications/push-subscriptions", { method: "POST", body: JSON.stringify(data) }, signal);
  },
  async unsubscribePush(endpoint: string, signal?: AbortSignal) {
    return this.request<void>(`/api/v1/notifications/push-subscriptions/${encodeURIComponent(endpoint)}`, { method: "DELETE" }, signal);
  },
  async listPushSubscriptions(signal?: AbortSignal) {
    return this.request<Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string; created_at: string }>>("/api/v1/notifications/push-subscriptions", {}, signal);
  },
  async getNotificationPreferences(signal?: AbortSignal) {
    return this.request<{
      id: string;
      user_id: string;
      email_enabled: boolean;
      sms_enabled: boolean;
      webpush_enabled: boolean;
      in_app_enabled: boolean;
      irrigation_alerts: boolean;
      weather_alerts: boolean;
      threshold_alerts: boolean;
      updated_at: string;
    }>("/api/v1/notifications/preferences", {}, signal);
  },
  async updateNotificationPreferences(data: {
    email_enabled?: boolean;
    sms_enabled?: boolean;
    webpush_enabled?: boolean;
    in_app_enabled?: boolean;
    irrigation_alerts?: boolean;
    weather_alerts?: boolean;
    threshold_alerts?: boolean;
  }, signal?: AbortSignal) {
    return this.request<{ id: string; user_id: string; updated_at: string }>("/api/v1/notifications/preferences", { method: "PATCH", body: JSON.stringify(data) }, signal);
  },
  async sendTestNotification(data: { channels?: string[]; title?: string; body?: string }, signal?: AbortSignal) {
    return this.request<Array<{ id: string; notification_id: string; channel: string; status: string; provider_message_id: string | null; error: string | null; attempts: number; created_at: string; updated_at: string }>>("/api/v1/notifications/test", { method: "POST", body: JSON.stringify(data) }, signal);
  },
  async listNotificationDeliveries(notificationId: string, signal?: AbortSignal) {
    return this.request<Array<{ id: string; notification_id: string; channel: string; status: string; provider_message_id: string | null; error: string | null; attempts: number; created_at: string; updated_at: string }>>(`/api/v1/notifications/${encodeURIComponent(notificationId)}/deliveries`, {}, signal);
  },
  async checkSmsDeliveryStatus(deliveryId: string, signal?: AbortSignal) {
    return this.request<{ delivery_id: string; status: string; provider_message_id: string | null; twilio_status?: string; twilio_error_code?: string | null; twilio_error_message?: string | null; date_sent?: string | null; date_updated?: string | null; error?: string }>(`/api/v1/notifications/deliveries/${encodeURIComponent(deliveryId)}/sms-status`, {}, signal);
  },
  async evaluateFieldAlerts(farmId: string, fieldId: string, signal?: AbortSignal) {
    return this.request<{ field_id: string; alerts_triggered: string[]; conditions_checked: string[]; errors: string[] }>(`/farms/${encodeURIComponent(farmId)}/fields/${encodeURIComponent(fieldId)}/alerts/evaluate`, { method: "POST" }, signal);
  },
  async generateFieldReport(farmId: string, fieldId: string, format: "csv" | "pdf", fromDate?: string, toDate?: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ format });
    if (fromDate) params.set("from_date", fromDate);
    if (toDate) params.set("to_date", toDate);
    const body = JSON.stringify({ field_id: fieldId, format, from_date: fromDate, to_date: toDate });
    if (!baseUrl) throw new ApiError("Backend API is not configured. Set VITE_API_BASE_URL.", 0);
    const headers = new Headers({ Accept: "*/*", "Content-Type": "application/json" });
    const token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await fetch(`${baseUrl}/farms/${encodeURIComponent(farmId)}/fields/${encodeURIComponent(fieldId)}/reports?${params}`, { method: "POST", body, headers, signal });
    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      throw new ApiError(`Report generation failed (${response.status}): ${bodyText}`, response.status);
    }
    return response.blob();
  },

  // --- Phase 7: Technical View (demo-only) — sensor validation ---
  async listSensorValidationLogs(params?: { sensor_id?: string; limit?: number; offset?: number }, signal?: AbortSignal) {
    const qs = new URLSearchParams();
    if (params?.sensor_id) qs.set("sensor_id", params.sensor_id);
    if (params?.limit !== undefined) qs.set("limit", String(params.limit));
    if (params?.offset !== undefined) qs.set("offset", String(params.offset));
    const url = `/api/v1/technical/sensor-validation${qs.toString() ? `?${qs}` : ""}`;
    return this.request<Array<{
      id: number;
      sensor_id: string;
      farm_id: string;
      field_id: string;
      recorded_at: string;
      soil_moisture: number | null;
      temperature: number | null;
      humidity: number | null;
      rainfall: number | null;
      quality_status: string;
      rejection_reason: string | null;
      validation_rules: string | null;
      created_at: string;
    }>>(url, {}, signal);
  },
  async injectTestReading(data: {
    sensor_code: string;
    soil_moisture?: number | null;
    temperature?: number | null;
    humidity?: number | null;
    rainfall?: number | null;
    irrigation_status?: boolean | null;
    recorded_at: string;
    source?: string;
  }, signal?: AbortSignal) {
    return this.request<{
      accepted: boolean;
      quality_status: string;
      rejection_reason: string | null;
      validation_rules: string[];
      sensor_id: string;
      sensor_code: string;
      farm_id: string;
      field_id: string;
      recorded_at: string;
      reading_id?: number;
    }>("/api/v1/technical/inject-reading", { method: "POST", body: JSON.stringify(data) }, signal);
  },

  // --- Phase 7: Field Sharing ---
  async listFieldShares(fieldId: string, signal?: AbortSignal) {
    return this.request<Array<{
      id: string;
      field_id: string;
      shared_with_user_id: string;
      shared_by_user_id: string;
      role: string;
      created_at: string;
    }>>(`/fields/${encodeURIComponent(fieldId)}/shares`, {}, signal);
  },
  async createFieldShare(fieldId: string, data: { shared_with_user_id: string; role: "view" | "manage" }, signal?: AbortSignal) {
    return this.request<{
      id: string;
      field_id: string;
      shared_with_user_id: string;
      shared_by_user_id: string;
      role: string;
      created_at: string;
    }>(`/fields/${encodeURIComponent(fieldId)}/shares`, { method: "POST", body: JSON.stringify(data) }, signal);
  },
  async deleteFieldShare(fieldId: string, shareId: string, signal?: AbortSignal) {
    return this.request<void>(`/fields/${encodeURIComponent(fieldId)}/shares/${encodeURIComponent(shareId)}`, { method: "DELETE" }, signal);
  },
  async checkFieldAccess(fieldId: string, signal?: AbortSignal) {
    return this.request<{ field_id: string; access: string; role: string }>(`/fields/${encodeURIComponent(fieldId)}/access`, {}, signal);
  },
};