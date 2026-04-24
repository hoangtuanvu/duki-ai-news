from app.models.user_preference import UserPreference


def test_preference_graph_fields_exist_on_model():
    cols = UserPreference.__table__.c

    assert "objective" in cols
    assert "preferred_depth" in cols
    assert "trust_sensitivity" in cols
    assert "reading_time_budget" in cols
    assert "preferred_topics_v2" in cols


def test_preference_graph_default_values():
    cols = UserPreference.__table__.c

    assert cols["trust_sensitivity"].default is not None
    assert cols["trust_sensitivity"].default.arg == 0.5
    assert cols["reading_time_budget"].default is not None
    assert cols["reading_time_budget"].default.arg == 5
    assert cols["preferred_topics_v2"].default is not None
    assert callable(cols["preferred_topics_v2"].default.arg)
