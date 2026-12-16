def task_payload(user_id, title="Read chapter"):
    return {"user_id": user_id, "title": title, "subject": "Biology", "date": "2026-01-02"}


def test_create_and_list_tasks(client, user):
    created = client.post("/api/tasks", json=task_payload(user.id))
    assert created.status_code == 200
    assert created.json()["title"] == "Read chapter"
    assert len(client.get("/api/tasks", params={"user_id": user.id}).json()) == 1


def test_toggle_task_done(client, user):
    created = client.post("/api/tasks", json=task_payload(user.id)).json()
    response = client.patch(f"/api/tasks/{created['id']}")
    assert response.status_code == 200
    assert response.json()["done"] is True


def test_delete_task(client, user):
    created = client.post("/api/tasks", json=task_payload(user.id)).json()
    response = client.delete(f"/api/tasks/{created['id']}")
    assert response.status_code == 200
    assert response.json()["deleted"] is True


def test_update_task(client, user):
    created = client.post("/api/tasks", json=task_payload(user.id)).json()
    response = client.put(f"/api/tasks/{created['id']}", json=task_payload(user.id, "Review chapter"))
    assert response.status_code == 200
    assert response.json()["title"] == "Review chapter"

