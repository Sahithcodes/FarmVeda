with open('C:/Users/venka/all works/Infosys/backend/app/main.py', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Find the right insertion point - after the last irrigation endpoint
insert_idx = None
for i, line in enumerate(lines):
    if 'def delete_schedule' in line:
        # Find the end of this function
        for j in range(i+1, len(lines)):
            if lines[j].strip() == '' and j+1 < len(lines) and not lines[j+1].startswith(' ') and not lines[j+1].startswith('\t'):
                insert_idx = j + 1
                break
        break

if insert_idx is None:
    insert_idx = 1178  # fallback

new_code = '''

# --- Irrigation Scheduling Optimizer Endpoints ---

@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule")
@app.get("/farms/{farm_id}/fields/{field_id}/irrigation-schedule")
def get_irrigation_schedule(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Get ML-based irrigation schedule recommendation for a field."""
    from app.services.scheduling import generate_irrigation_schedule
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    result = generate_irrigation_schedule(db, field_id)
    return result.to_dict()


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/confirm")
@app.post("/farms/{farm_id}/fields/{field_id}/irrigation-schedule/confirm")
def confirm_irrigation_schedule(farm_id: str, field_id: str, schedule_id: str = Query(...), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Confirm a recommended irrigation schedule (farmer approval)."""
    from app.services.scheduling import confirm_schedule
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    schedule = confirm_schedule(db, schedule_id, user.id)
    return {"id": schedule.id, "status": schedule.status, "message": "Schedule confirmed"}


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/cancel")
@app.post("/farms/{farm_id}/fields/{field_id}/irrigation-schedule/cancel")
def cancel_irrigation_schedule(farm_id: str, field_id: str, schedule_id: str = Query(...), db: Session = Depends(get_db), user: User = Depends(current_user)):
    """Cancel a scheduled irrigation."""
    from app.services.scheduling import cancel_schedule
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    schedule = cancel_schedule(db, schedule_id, user.id)
    return {"id": schedule.id, "status": schedule.status, "message": "Schedule cancelled"}


@app.post("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedule/complete")
@app.post("/farms/{farm_id}/fields/{field_id}/irrigation-schedule/complete")
def complete_irrigation_schedule(
    farm_id: str,
    field_id: str,
    schedule_id: str = Query(...),
    actual_duration_minutes: Optional[int] = None,
    water_usage_liters: Optional[float] = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user)
):
    """Mark an irrigation schedule as completed."""
    from app.services.scheduling import complete_schedule
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    event = complete_schedule(db, schedule_id, user.id, actual_duration_minutes, water_usage_liters)
    return {
        "id": event.id,
        "field_id": event.field_id,
        "duration_minutes": event.duration_minutes,
        "water_usage_liters": event.water_usage_liters,
        "status": event.status,
        "message": "Irrigation completed and recorded"
    }


@app.get("/api/v1/farms/{farm_id}/fields/{field_id}/irrigation-schedules")
@app.get("/farms/{farm_id}/fields/{field_id}/irrigation-schedules")
def list_irrigation_schedules(farm_id: str, field_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    """List all irrigation schedules for a field (including completed/cancelled)."""
    from app.main import IrrigationSchedule
    from sqlalchemy import select
    owned_farm(db, farm_id, user)
    owned_field(db, field_id, user)
    schedules = list(db.scalars(
        select(IrrigationSchedule)
        .where(IrrigationSchedule.field_id == field_id)
        .order_by(IrrigationSchedule.start_at.desc())
    ))
    return [
        {
            "id": s.id,
            "field_id": s.field_id,
            "mode": s.mode,
            "start_at": s.start_at.isoformat(),
            "duration_minutes": s.duration_minutes,
            "status": s.status,
        }
        for s in schedules
    ]
'''

lines.insert(insert_idx, new_code)

with open('C:/Users/venka/all works/Infosys/backend/app/main.py', 'w', encoding='utf-8') as f:
    f.writelines(lines)

print("Done")
