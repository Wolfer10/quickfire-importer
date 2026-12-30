export default {
 "abbreviation": [
  "item_id",
  "expanded_form_hu",
  "expanded_form_en"
 ],
 "actor": [
  "item_id",
  "born_on",
  "died_on",
  "gender_code",
  "gender_evidence_fact_id"
 ],
 "actor_birthplace": [
  "actor_item_id",
  "country_item_id",
  "city_item_id",
  "evidence_fact_id"
 ],
 "actor_nationality": [
  "actor_item_id",
  "country_item_id",
  "evidence_fact_id"
 ],
 "album": [
  "item_id",
  "release_date",
  "album_type"
 ],
 "album_artist": [
  "album_item_id",
  "artist_item_id",
  "evidence_fact_id"
 ],
 "animal_species": [
  "item_id",
  "scientific_name",
  "conservation_status",
  "biological_class",
  "class_evidence_url"
 ],
 "artist": [
  "item_id",
  "born_on",
  "died_on"
 ],
 "artwork": [
  "item_id",
  "created_year",
  "artwork_type",
  "museum_item_id"
 ],
 "artwork_artist": [
  "artwork_item_id",
  "artist_item_id",
  "artist_role",
  "evidence_fact_id"
 ],
 "athlete": [
  "item_id",
  "born_on",
  "died_on"
 ],
 "author": [
  "item_id",
  "born_on",
  "died_on"
 ],
 "award": [
  "item_id",
  "established_year",
  "award_type"
 ],
 "board_game": ["item_id","source_slug","original_title","release_year","play_styles","shared_outcome"],
 "book": [
  "item_id",
  "publication_year",
  "isbn",
  "is_hungarian_compulsory_reading",
  "compulsory_reading_level",
  "curriculum_reference_url"
 ],
 "book_author": [
  "book_item_id",
  "author_item_id",
  "evidence_fact_id"
 ],
 "brand": [
  "item_id",
  "founded_on",
  "industry"
 ],
 "category": [
  "id",
  "parent_id",
  "category_key",
  "name_hu",
  "name_en",
  "sort_order"
 ],
 "chemical_element": [
  "item_id",
  "symbol",
  "atomic_number",
  "atomic_mass",
  "period_number",
  "group_number"
 ],
 "city": [
  "item_id",
  "latitude",
  "longitude"
 ],
 "color": [
  "item_id",
  "hex_value",
  "color_key",
  "color_family",
  "aliases"
 ],
 "competition": [
  "item_id",
  "start_date",
  "end_date"
 ],
 "cooking_method": [
  "item_id"
 ],
 "country": [
  "item_id",
  "iso_alpha2",
  "iso_alpha3",
  "iso_numeric",
  "landlocked",
  "continent",
  "continent_source_url"
 ],
 "country_border": [
  "country_item_id",
  "neighboring_country_id",
  "border_kind",
  "evidence_fact_id"
 ],
 "country_capital": [
  "country_item_id",
  "city_item_id",
  "capital_role",
  "evidence_fact_id"
 ],
 "country_flag": [
  "country_item_id",
  "flag_item_id",
  "evidence_fact_id"
 ],
 "country_language": [
  "country_item_id",
  "language_item_id",
  "language_status",
  "evidence_fact_id"
 ],
 "director": [
  "item_id",
  "born_on",
  "died_on"
 ],
 "dish": [
  "item_id",
  "dish_type"
 ],
 "dish_ingredient": [
  "dish_item_id",
  "ingredient_item_id",
  "evidence_fact_id"
 ],
 "drink": [
  "item_id",
  "drink_type"
 ],
 "element_discoverer": [
  "element_item_id",
  "person_item_id",
  "discovery_year",
  "evidence_fact_id"
 ],
 "entity_type": [
  "id",
  "type_key",
  "label_hu",
  "label_en"
 ],
 "fact": [
  "id",
  "subject_item_id",
  "predicate_id",
  "value_kind",
  "object_item_id",
  "value_text",
  "value_integer",
  "value_decimal",
  "value_boolean",
  "value_date",
  "unit",
  "valid_from",
  "valid_to",
  "verification",
  "source_note",
  "created_at",
  "stable_key"
 ],
 "fact_source": [
  "fact_id",
  "source_id"
 ],
 "fact_template": [
  "id",
  "template_key",
  "answer_entity_type_id",
  "query_key",
  "query_parameters",
  "status",
  "minimum_answers",
  "maximum_answers",
  "created_at"
 ],
 "fact_template_prompt": [
  "template_id",
  "language_code",
  "prompt"
 ],
 "flag": [
  "item_id",
  "adopted_on"
 ],
 "flag_color": [
  "flag_item_id",
  "color_item_id",
  "evidence_fact_id"
 ],
 "food_item": [
  "item_id",
  "food_type"
 ],
 "game_topic": [
  "topic_key",
  "title",
  "prompt",
  "category_key",
  "type_key",
  "filter_kind",
  "filter_value",
  "letter_field",
  "letter_hint",
  "status",
  "sort_order"
 ],
 "generated_question": [
  "id",
  "template_id",
  "language_code",
  "prompt_snapshot",
  "query_parameters",
  "room_code",
  "generated_at",
  "data_as_of"
 ],
 "generated_question_answer": [
  "generated_question_id",
  "item_id"
 ],
 "genre": [
  "item_id",
  "media_type"
 ],
 "geographic_feature": [
  "item_id",
  "feature_kind",
  "evidence_url",
  "evidence_note"
 ],
 "habitat": [
  "item_id",
  "biome_type"
 ],
 "historical_event": [
  "item_id",
  "start_date",
  "end_date",
  "event_type"
 ],
 "historical_person": [
  "item_id",
  "born_on",
  "died_on"
 ],
 "historical_state": [
  "item_id",
  "start_date",
  "end_date",
  "state_type"
 ],
 "holiday": [
  "item_id",
  "holiday_type",
  "observed_rule"
 ],
 "ingredient": [
  "item_id",
  "ingredient_type"
 ],
 "invention": [
  "item_id",
  "invention_year"
 ],
 "item_attribute": [
  "item_id",
  "attribute_key",
  "value_text",
  "value_integer",
  "value_decimal",
  "value_boolean",
  "value_date",
  "unit",
  "evidence_fact_id"
 ],
 "item_source": [
  "item_id",
  "source_id",
  "source_note"
 ],
 "language": [
  "item_id",
  "iso_639_1",
  "iso_639_3",
  "script_code"
 ],
 "math_concept": [
  "item_id",
  "concept_type"
 ],
 "measurement_unit": [
  "item_id",
  "symbol",
  "unit_type"
 ],
 "movie": [
  "item_id",
  "release_date",
  "runtime_minutes",
  "original_language_item_id"
 ],
 "movie_cast": [
  "movie_item_id",
  "actor_item_id",
  "character_name",
  "billing_order",
  "evidence_fact_id"
 ],
 "movie_director": [
  "movie_item_id",
  "director_item_id",
  "evidence_fact_id"
 ],
 "movie_genre": [
  "movie_item_id",
  "genre_item_id",
  "evidence_fact_id"
 ],
 "music_artist": [
  "item_id",
  "artist_type",
  "formed_on"
 ],
 "national_park": [
  "item_id",
  "established_on",
  "area_km2"
 ],
 "organization": [
  "item_id",
  "founded_on",
  "organization_type"
 ],
 "plant_species": [
  "item_id",
  "scientific_name",
  "conservation_status"
 ],
 "predicate": [
  "id",
  "predicate_key",
  "label_hu",
  "label_en",
  "value_kind"
 ],
 "profession": [
  "item_id"
 ],
 "quiz_item": [
  "id",
  "entity_type_id",
  "stable_key",
  "name_hu",
  "name_en",
  "accepted_names",
  "source_url",
  "source_note",
  "verification",
  "created_at",
  "updated_at"
 ],
 "quiz_item_category": [
  "item_id",
  "category_id"
 ],
 "series_cast": [
  "series_item_id",
  "actor_item_id",
  "character_name",
  "evidence_fact_id"
 ],
 "series_creator": [
  "series_item_id",
  "creator_item_id",
  "evidence_fact_id"
 ],
 "series_genre": [
  "series_item_id",
  "genre_item_id",
  "evidence_fact_id"
 ],
 "social_platform": [
  "item_id",
  "launched_on"
 ],
 "song": [
  "item_id",
  "release_date",
  "language_item_id"
 ],
 "song_artist": [
  "song_item_id",
  "artist_item_id",
  "evidence_fact_id"
 ],
 "source": [
  "id",
  "source_key",
  "name",
  "source_url",
  "license_name",
  "license_url",
  "retrieved_at",
  "external_id",
  "source_note"
 ],
 "species_habitat": [
  "species_item_id",
  "habitat_item_id",
  "evidence_fact_id"
 ],
 "sport": [
  "item_id",
  "sport_type"
 ],
 "sports_team": [
  "item_id",
  "founded_on"
 ],
 "sports_team_member": [
  "athlete_item_id",
  "team_item_id",
  "start_date",
  "end_date",
  "evidence_fact_id"
 ],
 "treaty": [
  "item_id",
  "signed_on"
 ],
 "tv_series": [
  "item_id",
  "first_air_date",
  "last_air_date",
  "original_language_item_id"
 ],
 "war": [
  "item_id",
  "start_date",
  "end_date"
 ]
}
