def test_get_syllabus_progress_defaults_empty(client, user):
    response = client.get(f"/api/syllabus/{user.id}")
    assert response.status_code == 200
    assert response.json()["checked_ids"] == []


def test_put_syllabus_progress(client, user):
    response = client.put(f"/api/syllabus/{user.id}", json={"checked_ids": ["a", "b"]})
    assert response.status_code == 200
    assert response.json()["checked_ids"] == ["a", "b"]

