def test_send_chat_message(client, user):
    response = client.post("/api/chat", json={"user_id": user.id, "text": "Hello"})
    assert response.status_code == 200
    assert response.json()["text"] == "Hello"


def test_list_chat_messages(client, user):
    client.post("/api/chat", json={"user_id": user.id, "text": "Hello"})
    response = client.get("/api/chat")
    assert response.status_code == 200
    assert len(response.json()["messages"]) == 1


def test_post_chat_report(client, user):
    response = client.post("/api/chat/report", json={
        "user_id": user.id,
        "report": {"date": "2026-01-02", "notes": "Good progress"},
    })
    assert response.status_code == 200
    assert response.json()["kind"] == "report"


def test_toggle_chat_reaction(client, user):
    message = client.post("/api/chat", json={"user_id": user.id, "text": "Hello"}).json()
    response = client.post(f"/api/chat/{message['id']}/react", json={"user_id": user.id, "emoji": "👍"})
    assert response.status_code == 200
    assert user.id in response.json()["reactions"]["👍"]


def test_delete_own_chat_message(client, user):
    message = client.post("/api/chat", json={"user_id": user.id, "text": "Hello"}).json()
    response = client.delete(f"/api/chat/{message['id']}", params={"user_id": user.id})
    assert response.status_code == 200
    assert response.json()["deleted"] is True


def test_reject_empty_chat_message(client, user):
    response = client.post("/api/chat", json={"user_id": user.id, "text": "  "})
    assert response.status_code == 400


def test_cannot_delete_another_users_message(client, user, second_user):
    message = client.post("/api/chat", json={"user_id": user.id, "text": "Hello"}).json()
    response = client.delete(f"/api/chat/{message['id']}", params={"user_id": second_user.id})
    assert response.status_code == 403

