from rest_framework import serializers


class DailyReportSerializer(serializers.Serializer):
    category = serializers.CharField(read_only=True)
    date = serializers.DateField(read_only=True)
    food = serializers.CharField(read_only=True)
    reserved_count = serializers.IntegerField(read_only=True)
    cancelled_count = serializers.IntegerField(read_only=True)
    food_quantity = serializers.IntegerField(read_only=True)
    total_toman = serializers.IntegerField(read_only=True)
