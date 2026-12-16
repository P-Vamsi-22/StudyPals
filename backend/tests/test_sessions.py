def session_payload(user_id):
    return {
        "user_id": user_id,
        "subject": "Math",
        "topic": "Algebra",
        "mode": "Pomodoro",
        "minutes": 25,
        "started_at": "2026-01-01T10:00:00+00:00",
        "goal": "Finish exercises",
    }


def test_create_and_list_sessions(client, user):
    created = client.post("/api/sessions", json=session_payload(user.id))
    assert created.status_code == 200
    assert created.json()["subject"] == "Math"
    listing = client.get("/api/sessions", params={"user_id": user.id})
    assert listing.status_code == 200
    assert len(listing.json()) == 1


def test_clock_in_and_clock_out(client, user):
    started = client.post("/api/sessions/clock-in", json={"user_id": user.id})
    assert started.status_code == 200
    ended = client.post(f"/api/sessions/{started.json()['id']}/clock-out")
    assert ended.status_code == 200
    assert ended.json()["ended_at"]


def test_clock_in_conflicts_when_already_active(client, user):
    client.post("/api/sessions/clock-in", json={"user_id": user.id})
    response = client.post("/api/sessions/clock-in", json={"user_id": user.id})
    assert response.status_code == 409


def test_update_session_goal(client, user):
    created = client.post("/api/sessions", json=session_payload(user.id)).json()
    response = client.patch("/api/sessions/goal", json={"ids": [created["id"]], "done": True})
    assert response.status_code == 200
    assert response.json()["updated"] == [created["id"]]

