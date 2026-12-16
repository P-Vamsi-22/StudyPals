def preset_payload(user_id, name="Focus block"):
    return {
        "user_id": user_id,
        "name": name,
        "subject": "Math",
        "topic": "Algebra",
        "focus_minutes": 25,
        "break_minutes": 5,
        "sub_tasks": ["Exercises"],
    }


def test_create_and_list_pomodoro_presets(client, user):
    response = client.post("/api/pomodoros", json=preset_payload(user.id))
    assert response.status_code == 200
    assert response.json()["name"] == "Focus block"
    assert len(client.get("/api/pomodoros", params={"user_id": user.id}).json()) == 1


def test_delete_pomodoro_preset(client, user):
    preset = client.post("/api/pomodoros", json=preset_payload(user.id)).json()
    response = client.delete(f"/api/pomodoros/{preset['id']}")
    assert response.status_code == 200
    assert response.json()["deleted"] is True


def test_update_pomodoro_preset(client, user):
    preset = client.post("/api/pomodoros", json=preset_payload(user.id)).json()
    response = client.patch(f"/api/pomodoros/{preset['id']}", json=preset_payload(user.id, "Deep focus"))
    assert response.status_code == 200
    assert response.json()["name"] == "Deep focus"

