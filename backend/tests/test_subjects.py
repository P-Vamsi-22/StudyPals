def test_create_and_list_subjects(client, user):
    created = client.post("/api/subjects", json={"user_id": user.id, "name": "Physics"})
    assert created.status_code == 200
    assert created.json()["name"] == "Physics"
    assert len(client.get("/api/subjects", params={"user_id": user.id}).json()) == 1


def test_delete_subject(client, user):
    subject = client.post("/api/subjects", json={"user_id": user.id, "name": "Physics"}).json()
    response = client.delete(f"/api/subjects/{subject['id']}")
    assert response.status_code == 200
    assert response.json()["deleted"] is True


def test_update_subject(client, user):
    subject = client.post("/api/subjects", json={"user_id": user.id, "name": "Physics"}).json()
    response = client.put(f"/api/subjects/{subject['id']}", json={"user_id": user.id, "name": "Chemistry"})
    assert response.status_code == 200
    assert response.json()["name"] == "Chemistry"


def test_reject_empty_subject_name(client, user):
    response = client.post("/api/subjects", json={"user_id": user.id, "name": "  "})
    assert response.status_code == 400

