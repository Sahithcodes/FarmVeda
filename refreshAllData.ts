const refreshAllData = useCallback(async (requestedFarmId?: string, requestedFieldId?: string) => {
    try {
      await dbService.initializeDatabase();
      const userId = currentUser?.id;

      const [
        loadedFarms,
        loadedFields,
        loadedSensors,
        loadedActivities,
        loadedRecs,
        loadedHistory,
        prefs,
      ] = await Promise.all([
        dbService.getFarms(userId),
        dbService.getFields(undefined, userId),
        dbService.getSensors(undefined, userId),
        dbService.getDailyActivities(undefined, userId),
        dbService.getRecommendations(undefined, userId),
        dbService.getAssistantConversations(userId),
        dbService.getUserPreferences(userId),
      ]);

      let viewFarms = apiClient.configured ? [] : loadedFarms;
      let viewFields = apiClient.configured ? [] : loadedFields;
      let viewSensors = apiClient.configured ? [] : loadedSensors;
      let viewReadings: SensorReading[] = [];

      if (apiClient.configured) {
        try {
          const remoteFarms = await apiClient.request<Array<Record<string, any>>>("/farms");
          const remoteFields = await Promise.all(remoteFarms.map((f) =>
            apiClient.request<Array<Record<string, any>>>(/farms//fields)
          ));
          const remoteSensors = await apiClient.request<Array<Record<string, any>>>("/sensors");

          viewFarms = remoteFarms.map((f) => ({
            id: f.id,
            userId: f.farmer_id,
            name: f.farm_name,
            farmName: f.farm_name,
            ownerName: currentUser?.fullName || "",
            farmerName: currentUser?.fullName || "",
            location: f.location,
            village: f.village,
            district: f.district,
            state: f.state,
            totalArea: f.total_area,
            areaUnit: f.area_unit,
            createdAt: f.created_at,
          }));

          viewFields = remoteFields.flat().map((f) => ({
            id: f.id,
            farmId: f.farm_id,
            name: f.field_name,
            fieldName: f.field_name,
            cropType: f.crop_type,
            soilType: f.soil_type,
            areaAcres: f.area,
            fieldArea: f.area,
            sowingDate: f.planting_date || "",
            plantingDate: f.planting_date,
            irrigationType: f.irrigation_type,
          }));

          viewSensors = remoteSensors.map((s) => ({
            id: s.id,
            sensorCode: s.sensor_code,
            sensorId: s.sensor_code,
            sensorName: s.sensor_name,
            farmId: s.farm_id,
            fieldId: s.field_id,
            sensorType: s.sensor_type,
            type: s.sensor_type,
            status: s.status === "active" ? "online" : s.status,
            batteryLevel: 0,
            installedDate: s.installation_date || "",
            installationDate: s.installation_date,
            installationLocation: s.installation_location,
            lastUpdated: s.last_seen || s.created_at,
          }));

          const histories = await Promise.all(remoteSensors.map((s) =>
            apiClient.request<Array<Record<string, any>>>(/analytics/sensors//history?limit=500)
          ));
          viewReadings = histories.flat().map((r) => ({
            id: r.id,
            sensorId: r.sensor_id,
            farmId: r.farm_id,
            fieldId: r.field_id,
            timestamp: r.recorded_at,
            moisturePercent: r.soil_moisture,
            soilMoisture: r.soil_moisture,
            temperatureC: r.temperature,
            temperature: r.temperature,
            humidityPercent: r.humidity,
            humidity: r.humidity,
            rainfallMm: r.rainfall,
            rainfall: r.rainfall,
            irrigationActive: Boolean(r.irrigation_status),
            irrigationStatus: r.irrigation_status ? "ON" : "OFF",
            source: r.source,
          }));
        } catch {
          // Keep API mode empty rather than presenting local demo records as backend data.
        }
      }

      setFarms(viewFarms);
      setFields(viewFields);
      setSensors(viewSensors);
      setActivities(apiClient.configured ? [] : loadedActivities);
      setRecommendations(apiClient.configured ? [] : loadedRecs);
      setAssistantHistory(loadedHistory);
      setUserPrefs(prefs);

      // Check onboarding flag for this user
      const userOnboardingKey = "farmveda_onboarding_done_" + userId;
      const onboardingDone = localStorage.getItem(userOnboardingKey) || (userId === "usr-demo-01" ? "true" : null);
      if (!onboardingDone && (!prefs || !prefs.onboardingCompleted) && viewFarms.length === 0) {
        setOnboardingOpen(true);
      }

      // Set active farm & field
      const activeFarm =
        viewFarms.find((f) => f.id === requestedFarmId) ||
        viewFarms.find((f) => f.id === selectedFarmId) ||
        viewFarms[0];
      const activeFarmId = activeFarm?.id || "";
      setSelectedFarmId(activeFarmId);

      const activeFields = viewFields.filter((f) => f.farmId === activeFarmId);
      const activeField =
        activeFields.find((f) => f.id === requestedFieldId) ||
        activeFields.find((f) => f.id === selectedFieldId) ||
        activeFields[0];
      const activeFieldId = activeField?.id || "";
      setSelectedFieldId(activeFieldId);

      if (apiClient.configured && activeFieldId) {
        if (activeFarmId) {
          // Fetch farm-level ML recommendations (includes all fields)
          const farmRecResult = await apiClient
            .request<Record<string, any>>(/api/v1/farms//irrigation-recommendations)
            .catch(() => null);
          // Fetch field-level ML recommendation for the selected field
          const fieldRecResult = await apiClient
            .request<Record<string, any>>(/api/v1/farms//fields//irrigation-recommendation)
            .catch(() => null);
          const [statusResult, schedulesResult, historyResult] = await Promise.allSettled([
            apiClient.request<Record<string, any>>(/irrigation//status),
            apiClient.request<Array<Record<string, any>>>(/irrigation//schedules),
            apiClient.request<Array<Record<string, any>>>(/irrigation//history),
          ]);

          // Find the field-specific recommendation from farm-level response
          let fieldMlRec = undefined;
          if (farmRecResult && farmRecResult.fields) {
            fieldMlRec = farmRecResult.fields.find((f: any) => f.field_id === activeFieldId);
          }
          // Fallback to field-level endpoint if not found in farm-level
          if (!fieldMlRec && fieldRecResult) {
            fieldMlRec = fieldRecResult;
          }

          // Set ML recommendation state
          if (fieldMlRec) {
            setMlIrrigationRecommendation({
              irrigation_recommended: fieldMlRec.irrigation_recommended ?? fieldMlRec.irrigation_required_within_6h ?? null,
              probability: fieldMlRec.irrigation_probability ?? fieldMlRec.probability ?? null,
              predicted_irrigation_minutes: fieldMlRec.predicted_irrigation_minutes ?? fieldMlRec.suggested_minutes ?? null,
              recommended_action: fieldMlRec.recommendation ?? fieldMlRec.recommended_action ?? "Check sensor data",
              recommendation_source: fieldMlRec.recommendation_source ?? "ml",
              model_disclaimer: fieldMlRec.model_disclaimer,
              predicted_moisture_percent: fieldMlRec.predicted_moisture_percent ?? null,
              threshold: fieldMlRec.threshold ?? null,
              safety_override: fieldMlRec.safety_override ?? false,
              current_moisture: fieldMlRec.current_moisture ?? null,
              reason: fieldMlRec.reason ?? fieldMlRec.weather_consideration,
              weather_consideration: fieldMlRec.weather_consideration,
              model_version: fieldMlRec.model_version,
            });
          } else {
            setMlIrrigationRecommendation(undefined);
          }
          // Keep backward compatibility
          setIrrigationRecommendation(fieldMlRec ? {
            irrigation_recommended: fieldMlRec.irrigation_recommended ?? fieldMlRec.irrigation_required_within_6h ?? null,
            predicted_moisture_percent: fieldMlRec.predicted_moisture_percent ?? null,
            threshold: fieldMlRec.threshold ?? null,
            recommended_action: fieldMlRec.recommendation ?? fieldMlRec.recommended_action ?? "Check sensor data",
            model_disclaimer: fieldMlRec.model_disclaimer,
          } : undefined);

          setBackendIrrigationStatus(statusResult.status === "fulfilled" ? statusResult.value : undefined);
          setBackendSchedules(schedulesResult.status === "fulfilled" ? schedulesResult.value : []);
          setBackendIrrigationHistory(historyResult.status === "fulfilled" ? historyResult.value : []);
        } else {
          setBackendIrrigationStatus(undefined);
          setBackendSchedules([]);
          setBackendIrrigationHistory([]);
        }
      } else {
        setBackendIrrigationStatus(undefined);
        setBackendSchedules([]);
        setBackendIrrigationHistory([]);
      }

      // Load latest reading & history for selected field
      if (activeFieldId || activeFarmId) {
        const latest = await dbService.getLatestReading(activeFieldId, activeFarmId);
        const remoteFieldReadings = viewReadings
          .filter((r) => r.fieldId === activeFieldId)
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setLatestReading(apiClient.configured ? remoteFieldReadings[0] : (remoteFieldReadings[0] || latest));

        const history = apiClient.configured ? [] : await dbService.getReadingsHistory(activeFieldId, 30);
        setReadingsHistory(apiClient.configured ? remoteFieldReadings : (remoteFieldReadings.length ? remoteFieldReadings : history));

        // Load active irrigation schedule
        if (activeFieldId) {
          const schedule = apiClient.configured ? undefined : await dbService.getIrrigationSchedule(activeFieldId);
          setIrrigationSchedule(schedule);
        }
      } else {
        setLatestReading(undefined);
        setReadingsHistory([]);
        setIrrigationSchedule(undefined);
      }
    } catch (e) {
      console.error("Data load error:", e);
    } finally {
      setLoading(false);
    }
  }, [currentUser?.id, selectedFarmId, selectedFieldId]);