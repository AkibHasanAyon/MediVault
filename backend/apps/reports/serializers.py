from rest_framework import serializers
from .models import MonthlyHealthReport

class MonthlyHealthReportSerializer(serializers.ModelSerializer):
    pdf_url = serializers.SerializerMethodField()

    class Meta:
        model = MonthlyHealthReport
        fields = [
            'id',
            'patient',
            'report_year',
            'report_month',
            'report_title',
            'glucose_readings_count',
            'glucose_average_mmol',
            'bp_readings_count',
            'danger_alerts_count',
            'adherence_percentage',
            'doses_taken',
            'doses_scheduled',
            'is_insufficient_data',
            'ai_summary_narrative',
            'narrative_source',
            'pdf_url',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'created_at']

    def get_pdf_url(self, obj) -> str | None:
        # Authenticated endpoint; media is not served publicly.
        return f"/api/v1/reports/{obj.id}/download/" if obj.pdf_file else None


class GenerateReportInputSerializer(serializers.Serializer):
    year = serializers.IntegerField(min_value=2020, max_value=2050, required=True)
    month = serializers.IntegerField(min_value=1, max_value=12, required=True)

